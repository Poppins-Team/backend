import path from 'node:path';
import ts from 'typescript';

/**
 * Escáner de SQL concatenado (S6, RS-09). Revisa cada plantilla o concatenación con SQL de los repositorios y exige
 * que todo lo interpolado sea texto fijo del código:
 * - literales, y constantes (del archivo o importadas) cuyo valor también es fijo;
 * - una búsqueda en un mapa constante (`ORDER_BY[q.sort]`, `COLUMN[recipient.type]`): la llave puede venir de fuera,
 *   el valor no;
 * - un condicional cuyas dos ramas son fijas (la condición puede depender de datos);
 * - una función del código llamada con argumentos fijos (`norm('d.sector')`), o `.map(…).join(…)` cuyo callback
 *   devuelve texto fijo;
 * - el número de un marcador `$${i + 2}` (solo números).
 * Cualquier otro valor (un parámetro de función, un campo de un filtro, una variable) es un hallazgo: los datos van
 * siempre como parámetros `$n`.
 */

export interface SqlInterpolationFinding {
  file: string;
  line: number;
  expression: string;
}

const SQL_TEXT = /\b(select|insert\s+into|update\s+\S+\s+set|delete\s+from|where|order\s+by|from\s+(public|interno)\.)/i;

type Scope = ReadonlySet<ts.Symbol>;

class Analyzer {
  private readonly checker: ts.TypeChecker;
  private readonly visiting = new Set<ts.Node>();

  constructor(program: ts.Program) {
    this.checker = program.getTypeChecker();
  }

  /** `trusted`: parámetros de una función que, en esta llamada, reciben valores fijos. */
  isFixed(node: ts.Expression, trusted: Scope = new Set()): boolean {
    if (this.visiting.has(node)) return true;
    this.visiting.add(node);
    try {
      return this.check(node, trusted);
    } finally {
      this.visiting.delete(node);
    }
  }

  private check(node: ts.Expression, trusted: Scope): boolean {
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return true;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      return this.isFixed(node.expression, trusted);
    }
    if (ts.isTemplateExpression(node)) {
      const texts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      return node.templateSpans.every((s, i) => this.isPlaceholderNumber(s, texts[i] ?? '') || this.isFixed(s.expression, trusted));
    }
    if (ts.isConditionalExpression(node)) return this.isFixed(node.whenTrue, trusted) && this.isFixed(node.whenFalse, trusted);
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.PlusToken) return this.isFixed(node.left, trusted) && this.isFixed(node.right, trusted);
      if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
        return this.isFixed(node.left, trusted) && this.isFixed(node.right, trusted);
      }
      return false;
    }
    if (ts.isIdentifier(node)) return this.identifierIsFixed(node, trusted);
    if (ts.isElementAccessExpression(node)) return this.isConstantMap(node.expression);
    if (ts.isPropertyAccessExpression(node)) return this.isConstantMap(node.expression);
    if (ts.isCallExpression(node)) return this.callIsFixed(node, trusted);
    if (ts.isArrayLiteralExpression(node)) return node.elements.every((e) => ts.isSpreadElement(e) ? this.isFixed(e.expression, trusted) : this.isFixed(e, trusted));
    return false;
  }

  private declarationOf(node: ts.Node): ts.Declaration | undefined {
    let symbol = this.checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = this.checker.getAliasedSymbol(symbol);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  }

  private symbolOf(node: ts.Node): ts.Symbol | undefined {
    return this.checker.getSymbolAtLocation(node);
  }

  private identifierIsFixed(node: ts.Identifier, trusted: Scope): boolean {
    const symbol = this.symbolOf(node);
    if (symbol && trusted.has(symbol)) return true;
    const decl = this.declarationOf(node);
    if (!decl) return false;
    if (ts.isVariableDeclaration(decl) && decl.initializer && ts.isVariableDeclarationList(decl.parent)
      && (decl.parent.flags & ts.NodeFlags.Const) !== 0) {
      return this.isFixed(decl.initializer, trusted);
    }
    return false;
  }

  /** Un objeto o arreglo constante cuyos valores son todos fijos (un mapa de lista blanca). */
  private isConstantMap(node: ts.Expression): boolean {
    let target = node;
    while (ts.isParenthesizedExpression(target) || ts.isAsExpression(target) || ts.isSatisfiesExpression(target)) target = target.expression;
    if (!ts.isIdentifier(target)) return false;
    const decl = this.declarationOf(target);
    if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer) return false;
    if (!ts.isVariableDeclarationList(decl.parent) || (decl.parent.flags & ts.NodeFlags.Const) === 0) return false;
    let init: ts.Expression = decl.initializer;
    while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression;
    if (ts.isArrayLiteralExpression(init)) return init.elements.every((e) => !ts.isSpreadElement(e) && this.isFixed(e));
    if (!ts.isObjectLiteralExpression(init)) return false;
    return init.properties.every((p) => ts.isPropertyAssignment(p) && this.isFixed(p.initializer));
  }

  private callIsFixed(node: ts.CallExpression, trusted: Scope): boolean {
    const callee = node.expression;
    // `list.map((k, i) => …).join(', ')`: el callback debe devolver texto fijo (sus parámetros no son de confianza,
    // salvo como llave de un mapa constante o como número de marcador).
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'join'
      && ts.isCallExpression(callee.expression) && ts.isPropertyAccessExpression(callee.expression.expression)
      && callee.expression.expression.name.text === 'map') {
      const fn = callee.expression.arguments[0];
      const separator = node.arguments[0];
      if (separator && !this.isFixed(separator, trusted)) return false;
      return !!fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && this.functionReturnsFixed(fn, trusted);
    }
    // `orderClause(lista blanca, campo, dirección, orden por defecto, desempate)` (D-1): el campo y la dirección pueden venir
    // de fuera porque solo eligen una entrada de la lista blanca; la lista, el orden por defecto y el desempate son fijos.
    if (ts.isIdentifier(callee) && callee.text === 'orderClause') {
      const [whitelist, , , fallback, tieBreaker] = node.arguments;
      const fixedMap = !!whitelist && (ts.isObjectLiteralExpression(whitelist)
        ? whitelist.properties.every((p) => ts.isPropertyAssignment(p) && this.isFixed(p.initializer, trusted))
        : this.isFixed(whitelist, trusted));
      return fixedMap && !!fallback && this.isFixed(fallback, trusted) && !!tieBreaker && this.isFixed(tieBreaker, trusted);
    }
    // Una función del código: devuelve texto fijo si sus argumentos lo son.
    if (ts.isIdentifier(callee)) {
      const decl = this.declarationOf(callee);
      let fn: ts.SignatureDeclaration | undefined;
      if (decl && ts.isFunctionDeclaration(decl)) fn = decl;
      else if (decl && ts.isVariableDeclaration(decl) && decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) fn = decl.initializer;
      if (!fn) return false;
      const params = new Set<ts.Symbol>(trusted);
      for (const [i, p] of fn.parameters.entries()) {
        const arg = node.arguments[i];
        const sym = ts.isIdentifier(p.name) ? this.symbolOf(p.name) : undefined;
        if (sym && arg && this.isFixed(arg, trusted)) params.add(sym);
      }
      return this.functionReturnsFixed(fn, params);
    }
    return false;
  }

  private functionReturnsFixed(fn: ts.SignatureDeclaration, trusted: Scope): boolean {
    if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && !ts.isBlock(fn.body)) return this.isFixed(fn.body, trusted);
    const body = (fn as ts.FunctionLikeDeclarationBase).body;
    if (!body || !ts.isBlock(body)) return false;
    const returns: ts.Expression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isReturnStatement(n) && n.expression) returns.push(n.expression);
      if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
    };
    ts.forEachChild(body, visit);
    return returns.length > 0 && returns.every((r) => this.isFixed(r, trusted));
  }

  /** El span es el número de un marcador `$${…}`: se acepta cualquier expresión de tipo número. */
  isPlaceholderNumber(span: ts.TemplateSpan, previousText: string): boolean {
    if (!previousText.endsWith('$')) return false;
    const type = this.checker.getTypeAtLocation(span.expression);
    return (type.flags & ts.TypeFlags.NumberLike) !== 0;
  }

  /**
   * Parámetros de un helper de módulo (`function f(x)` o `const f = (x) => …` en el nivel superior): se aceptan en
   * su definición porque cada llamada desde una consulta se revisa con sus argumentos (`callIsFixed`). Los
   * parámetros de un método o de un callback no: esos sí reciben datos.
   */
  private moduleHelperParams(n: ts.Node): Scope {
    let fn: ts.Node | undefined = n.parent;
    while (fn && !ts.isFunctionLike(fn)) fn = fn.parent;
    if (!fn) return new Set();
    const topLevel = (ts.isFunctionDeclaration(fn) && ts.isSourceFile(fn.parent))
      || ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isVariableDeclaration(fn.parent)
        && ts.isVariableStatement(fn.parent.parent.parent) && ts.isSourceFile(fn.parent.parent.parent.parent));
    if (!topLevel || !this.isReturnedFragment(n, fn)) return new Set();
    const params = (fn as ts.SignatureDeclaration).parameters;
    return new Set(params.flatMap((p) => {
      const s = ts.isIdentifier(p.name) ? this.symbolOf(p.name) : undefined;
      return s ? [s] : [];
    }));
  }

  /** El fragmento es lo que devuelve el helper (y no algo que el helper ejecuta o guarda). */
  private isReturnedFragment(n: ts.Node, fn: ts.Node): boolean {
    let current: ts.Node = n;
    while (current.parent && current.parent !== fn) {
      const p: ts.Node = current.parent;
      if (ts.isReturnStatement(p)) return true;
      if (!(ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p) || ts.isBinaryExpression(p)
        || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) || ts.isAsExpression(p))) return false;
      current = p;
    }
    // Cuerpo de expresión de una flecha: `(x) => \`…\``.
    return current.parent === fn && ts.isArrowFunction(fn) && fn.body === current;
  }

  findings(file: ts.SourceFile, root: string): SqlInterpolationFinding[] {
    const out: SqlInterpolationFinding[] = [];
    const report = (n: ts.Node) => out.push({
      file: path.relative(root, file.fileName).replace(/\\/g, '/'),
      line: file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1,
      expression: n.getText(file),
    });
    const visit = (n: ts.Node): void => {
      if (ts.isTemplateExpression(n)) {
        const texts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
        if (SQL_TEXT.test(texts.join(' '))) {
          const trusted = this.moduleHelperParams(n);
          n.templateSpans.forEach((span, i) => {
            if (this.isPlaceholderNumber(span, texts[i] ?? '')) return;
            if (!this.isFixed(span.expression, trusted)) report(span.expression);
          });
        }
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const sides = [n.left, n.right];
        if (sides.some((s) => ts.isStringLiteralLike(s) && SQL_TEXT.test(s.text))) {
          const trusted = this.moduleHelperParams(n);
          for (const s of sides) if (!this.isFixed(s, trusted)) report(s);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(file);
    return out;
  }
}

/** Escanea los archivos dados (rutas absolutas) con el tsconfig del proyecto. */
export function scanSqlInterpolations(files: readonly string[], root: string): SqlInterpolationFinding[] {
  const program = ts.createProgram([...files], {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true, noEmit: true, skipLibCheck: true, allowJs: false,
  });
  const analyzer = new Analyzer(program);
  return files.flatMap((f) => {
    const source = program.getSourceFile(f);
    return source ? analyzer.findings(source, root) : [];
  });
}
