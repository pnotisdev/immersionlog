/** Test helper: every phrase the source passes to `t("…")`, read from the syntax tree. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export function phrasesInSource(root = join(process.cwd(), "src")): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.test\./.test(file) || file.startsWith(join("lib", "i18n"))) continue;
    const text = readFileSync(join(root, file), "utf8");
    if (!text.includes("@/lib/i18n")) continue;
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const collect = (n: ts.Expression) => {
      if (ts.isStringLiteralLike(n)) found.set(n.text, file);
      else if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach(collect);
      else if (ts.isBinaryExpression(n)) collect(n.right);
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.arguments.length > 0) {
        const callee = n.expression.getText();
        // `t(…)`, and `(await getT())(…)` in generateMetadata.
        if (callee === "t" || callee === "tr" || callee.includes("getT()")) collect(n.arguments[0]);
      }
      ts.forEachChild(n, visit);
    };
    visit(tree);
  }
  return found;
}
