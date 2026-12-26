export class DocumentSearch {
  private container: HTMLElement;
  private hits: HTMLElement[] = [];
  private currentIndex = -1;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  clear(): void {
    const marks = this.container.querySelectorAll("mark.folio-find-hit");
    for (const mark of marks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark);
      parent.normalize();
    }
    this.hits = [];
    this.currentIndex = -1;
  }

  search(query: string, caseSensitive: boolean): { total: number; current: number } {
    this.clear();
    const needle = query.trim();
    if (!needle) {
      return { total: 0, current: 0 };
    }

    const needleNorm = caseSensitive ? needle : needle.toLowerCase();
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(this.container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest("svg, .katex, .code-block-header, script, style")) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });

    let current = walker.nextNode();
    while (current) {
      textNodes.push(current as Text);
      current = walker.nextNode();
    }

    for (const node of textNodes) {
      const text = node.nodeValue ?? "";
      const haystack = caseSensitive ? text : text.toLowerCase();
      let start = 0;
      let matchIdx = haystack.indexOf(needleNorm, start);
      if (matchIdx === -1) continue;

      const frag = document.createDocumentFragment();
      while (matchIdx !== -1) {
        if (matchIdx > start) {
          frag.appendChild(document.createTextNode(text.slice(start, matchIdx)));
        }
        const mark = document.createElement("mark");
        mark.className = "folio-find-hit";
        mark.textContent = text.slice(matchIdx, matchIdx + needle.length);
        frag.appendChild(mark);
        this.hits.push(mark);

        start = matchIdx + needle.length;
        matchIdx = haystack.indexOf(needleNorm, start);
      }
      if (start < text.length) {
        frag.appendChild(document.createTextNode(text.slice(start)));
      }
      node.replaceWith(frag);
    }

    if (this.hits.length > 0) {
      this.currentIndex = 0;
      this.activateCurrent();
    }

    return {
      total: this.hits.length,
      current: this.hits.length > 0 ? this.currentIndex + 1 : 0,
    };
  }

  step(delta: 1 | -1): { total: number; current: number } {
    if (this.hits.length === 0) {
      return { total: 0, current: 0 };
    }
    this.hits[this.currentIndex]?.classList.remove("is-current");
    this.currentIndex = (this.currentIndex + delta + this.hits.length) % this.hits.length;
    this.activateCurrent();
    return {
      total: this.hits.length,
      current: this.currentIndex + 1,
    };
  }

  private activateCurrent(): void {
    const hit = this.hits[this.currentIndex];
    if (!hit) return;
    hit.classList.add("is-current");
    hit.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}
