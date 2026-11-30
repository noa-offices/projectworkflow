export type BrandCategory = {
  id: string;
  brand_id: string;
  parent_id: string | null;
  name: string;
  code: string | null;
  description: string | null;
  is_active: boolean;
  sort_order: number;
};

export type BrandCategoryBranch = { main: BrandCategory; subs: BrandCategory[] };

export function buildBrandCategoryTrees(categories: readonly BrandCategory[]) {
  const ordered = categories.filter((category) => category.is_active).sort(
    (left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name, "en"),
  );
  const trees = new Map<string, BrandCategoryBranch[]>();
  const branches = new Map<string, BrandCategoryBranch>();

  for (const main of ordered) {
    if (main.parent_id) continue;
    const branch: BrandCategoryBranch = { main, subs: [] };
    const tree = trees.get(main.brand_id) ?? [];
    tree.push(branch);
    trees.set(main.brand_id, tree);
    branches.set(main.id, branch);
  }

  for (const sub of ordered) {
    const branch = sub.parent_id ? branches.get(sub.parent_id) : undefined;
    if (branch?.main.brand_id === sub.brand_id) branch.subs.push(sub);
  }

  return trees;
}

export function visibleBrandCategories(
  tree: readonly BrandCategoryBranch[],
  search: string,
  selectedMainId: string,
  openOverrides: ReadonlyMap<string, boolean>,
) {
  const query = search.trim().toLowerCase();

  return tree.flatMap(({ main, subs }) => {
    const mainMatches = main.name.toLowerCase().includes(query);
    const visibleSubs = mainMatches ? subs : subs.filter((sub) => sub.name.toLowerCase().includes(query));
    if (!mainMatches && !visibleSubs.length) return [];

    return [{
      main,
      subs: visibleSubs,
      subCount: subs.length,
      open: openOverrides.get(main.id) ?? (main.id === selectedMainId || !mainMatches),
    }];
  });
}
