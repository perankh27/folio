(() => {
  try {
    const scheme = localStorage.getItem("folio-color-scheme");
    if (scheme === "light" || scheme === "dark") {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute("content", scheme);
    }
    const theme = localStorage.getItem("folio-theme") || "breeze";
    document.documentElement.dataset.theme = theme;
    const width = localStorage.getItem("folio-width") || "comfortable";
    document.documentElement.dataset.width = width;
  } catch {
    // Ignore storage access errors
  }
})();
