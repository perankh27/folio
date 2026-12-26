export interface OutlineItem {
  id: string;
  level: number;
  text: string;
}

export interface FrontmatterEntry {
  key: string;
  value: string;
}

export interface DocumentStats {
  words: number;
  lines: number;
  readingMinutes: number;
}

export interface RenderedDocument {
  path: string;
  fileName: string;
  parentDir: string;
  title: string;
  html: string;
  outline: OutlineItem[];
  frontmatter: FrontmatterEntry[];
  stats: DocumentStats;
}

export interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
}

export interface FlatFileItem {
  name: string;
  relativePath: string;
  path: string;
}

export interface FolderSnapshot {
  rootPath: string;
  rootName: string;
  tree: TreeNode[];
  flatFiles: FlatFileItem[];
}

export interface ResolvedLink {
  kind: "anchor" | "external" | "markdown" | "file" | "missing";
  path: string | null;
  anchor: string | null;
}

export interface TabEntry {
  id: string;
  path: string;
  doc: RenderedDocument;
  scrollTop: number;
  history: string[];
  historyIndex: number;
}
