// Import boundaries. Workspace packages resolve to packages/<name>/...
const TEST = "\\.test\\.tsx?$|_test\\.ts$";
const WORKSPACE = "^(packages|apps)/";
const rule = (name, from, to) => ({ name, severity: "error", from, to });
const only = (name, pkg, allowed) =>
  rule(name, { path: `^packages/${pkg}/` }, { path: WORKSPACE, pathNot: `^packages/(${allowed})/` });
const typesOnly = (pkg) =>
  rule(`${pkg}-imports-types-only`, { path: `^packages/${pkg}/src`, pathNot: TEST },
    { path: "^packages/(domain-core|contracts)/", dependencyTypesNot: ["type-only"] });

module.exports = {
  forbidden: [
    only("domain-core-boundary", "domain-core", "domain-core|contracts"),
    rule("domain-core-no-libraries", { path: "^packages/domain-core/src", pathNot: TEST }, { path: "node_modules" }),
    only("contracts-standalone", "contracts", "contracts"),
    only("design-tokens-standalone", "design-tokens", "design-tokens"),
    only("ui-boundary", "ui", "ui|design-tokens|domain-core|contracts"),
    typesOnly("ui"),
    only("ui-science-boundary", "ui-science", "ui-science|ui|design-tokens|domain-core|contracts"),
    typesOnly("ui-science"),
    only("web-client-boundary", "web-client", "web-client|contracts|domain-core"),
    rule("no-edition-outside-editions", { path: "^apps/web/src", pathNot: "^apps/web/src/editions/" },
      { path: "^apps/web/src/editions/[^/]+/" }),
    rule("atoms-are-lowest", { path: "^packages/ui/src/atoms/" }, { path: "^packages/ui/src/(molecules|organisms|templates)/" }),
    rule("molecules-below-organisms", { path: "^packages/ui/src/molecules/" }, { path: "^packages/ui/src/(organisms|templates)/" }),
    rule("organisms-below-templates", { path: "^packages/ui/src/organisms/" }, { path: "^packages/ui/src/templates/" }),
    rule("materials-not-quantum", { path: "^apps/web/src/editions/materials/" }, { path: "^apps/web/src/editions/quantum/" }),
    rule("quantum-not-materials", { path: "^apps/web/src/editions/quantum/" }, { path: "^apps/web/src/editions/materials/" }),
    rule("packages-not-apps", { path: "^packages/" }, { path: "^apps/" }),
    rule("web-not-server-kit", { path: "^(apps/web|packages/web-client)/" }, { path: "^packages/server-kit/|^@bstudio/server-kit" }),
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(dist|generated)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "require", "node", "default", "types"] },
  },
};
