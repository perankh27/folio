use ammonia::{Builder, UrlRelative};
use comrak::nodes::{AstNode, NodeValue};
use comrak::{Arena, Options, format_html, parse_document};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineItem {
    pub id: String,
    pub level: u8,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontmatterEntry {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentStats {
    pub words: usize,
    pub lines: usize,
    pub reading_minutes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedDocument {
    pub path: String,
    pub file_name: String,
    pub parent_dir: String,
    pub title: String,
    pub html: String,
    pub outline: Vec<OutlineItem>,
    pub frontmatter: Vec<FrontmatterEntry>,
    pub stats: DocumentStats,
}

fn comrak_options() -> Options<'static> {
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.tagfilter = true;
    options.extension.table = true;
    options.extension.autolink = true;
    options.extension.tasklist = true;
    options.extension.superscript = true;
    options.extension.footnotes = true;
    options.extension.description_lists = true;
    options.extension.front_matter_delimiter = Some("---".to_string());
    options.extension.math_dollars = true;
    options.extension.math_code = true;
    options.extension.alerts = true;
    options.extension.underline = true;
    options.extension.subscript = true;

    options.parse.smart = true;

    // Allow harmless GitHub README HTML (<details>, <kbd>, <img width=...>, etc.)
    // which is then strictly sanitized via ammonia below.
    options.render.unsafe_ = true;
    options.render.github_pre_lang = true;
    options
}

fn collect_plain_text<'a>(node: &'a AstNode<'a>, out: &mut String) {
    match &node.data.borrow().value {
        NodeValue::Text(t) | NodeValue::Code(comrak::nodes::NodeCode { literal: t, .. }) => {
            out.push_str(t);
        }
        NodeValue::SoftBreak | NodeValue::LineBreak => out.push(' '),
        NodeValue::Math(m) => out.push_str(&m.literal),
        _ => {
            for child in node.children() {
                collect_plain_text(child, out);
            }
        }
    }
}

fn slugify(text: &str, seen: &mut HashMap<String, usize>) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;

    for ch in text.trim().chars() {
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                slug.push(lc);
            }
            prev_dash = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }

    let base = slug.trim_end_matches('-').to_string();
    let base = if base.is_empty() {
        "section".to_string()
    } else {
        base
    };

    let count = seen.entry(base.clone()).or_insert(0);
    let unique = if *count == 0 {
        base
    } else {
        format!("{base}-{}", *count)
    };
    *count += 1;
    unique
}

fn parse_frontmatter(raw: &str) -> Vec<FrontmatterEntry> {
    let mut entries = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed == "---" || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_string();
            let value = v
                .trim()
                .trim_matches('"')
                .trim_matches('\'')
                .to_string();
            if !key.is_empty() && !value.is_empty() {
                entries.push(FrontmatterEntry { key, value });
            }
        }
    }
    entries
}

fn rewrite_ast<'a>(
    root: &'a AstNode<'a>,
    base_dir: &Path,
    outline: &mut Vec<OutlineItem>,
    frontmatter: &mut Vec<FrontmatterEntry>,
) {
    let mut slug_counts: HashMap<String, usize> = HashMap::new();
    let mut frontmatter_nodes = Vec::new();

    for node in root.descendants() {
        let mut data = node.data.borrow_mut();
        match &mut data.value {
            NodeValue::FrontMatter(raw) => {
                *frontmatter = parse_frontmatter(raw);
                frontmatter_nodes.push(node);
            }
            NodeValue::Heading(heading) => {
                let level = heading.level;
                drop(data);
                let mut text = String::new();
                collect_plain_text(node, &mut text);
                let text = text.trim().to_string();
                let id = slugify(&text, &mut slug_counts);
                outline.push(OutlineItem { id, level, text });
            }
            NodeValue::Image(link) => {
                if let Some(rewritten) = rewrite_local_asset_url(&link.url, base_dir) {
                    link.url = rewritten;
                }
            }
            _ => {}
        }
    }

    for fm_node in frontmatter_nodes {
        fm_node.detach();
    }
}

pub fn rewrite_local_asset_url(url: &str, base_dir: &Path) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("data:")
        || trimmed.starts_with("folio-local:")
        || trimmed.starts_with('#')
    {
        return None;
    }

    let without_query = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let decoded = urlencoding::decode(without_query)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| without_query.to_string());

    let candidate: PathBuf = if Path::new(&decoded).is_absolute() {
        PathBuf::from(&decoded)
    } else {
        base_dir.join(&decoded)
    };

    let resolved = candidate.canonicalize().unwrap_or(candidate);
    let encoded = urlencoding::encode(&resolved.to_string_lossy()).into_owned();
    Some(format!("folio-local://localhost/{encoded}"))
}

fn inject_heading_ids(html: &str, outline: &[OutlineItem]) -> String {
    let mut result = String::with_capacity(html.len() + outline.len() * 24);
    let mut rest = html;
    let mut idx = 0usize;

    while idx < outline.len() {
        let level = outline[idx].level;
        let open_tag = format!("<h{level}");
        if let Some(pos) = rest.find(&open_tag) {
            let after_tag = &rest[pos + open_tag.len()..];
            let next_char = after_tag.chars().next();
            if matches!(next_char, Some('>') | Some(' ')) {
                result.push_str(&rest[..pos + open_tag.len()]);
                result.push_str(&format!(" id=\"{}\"", outline[idx].id));
                rest = after_tag;
                idx += 1;
                continue;
            }
            result.push_str(&rest[..pos + open_tag.len()]);
            rest = after_tag;
        } else {
            break;
        }
    }
    result.push_str(rest);
    result
}

fn rewrite_raw_html_img_srcs(html: &str, base_dir: &Path) -> String {
    // Rewrites relative src="..." attributes on raw HTML <img> tags (e.g. GitHub READMEs).
    let mut out = String::with_capacity(html.len());
    let mut rest = html;

    while let Some(img_pos) = rest.find("<img ") {
        out.push_str(&rest[..img_pos]);
        let after_img = &rest[img_pos..];
        let Some(tag_end) = after_img.find('>') else {
            out.push_str(after_img);
            return out;
        };
        let tag = &after_img[..=tag_end];
        if let Some(src_start) = tag.find("src=\"") {
            let val_start = src_start + 5;
            if let Some(val_end_rel) = tag[val_start..].find('"') {
                let raw_src = &tag[val_start..val_start + val_end_rel];
                if let Some(rewritten) = rewrite_local_asset_url(raw_src, base_dir) {
                    out.push_str(&tag[..val_start]);
                    out.push_str(&rewritten);
                    out.push_str(&tag[val_start + val_end_rel..]);
                    rest = &after_img[tag_end + 1..];
                    continue;
                }
            }
        }
        out.push_str(tag);
        rest = &after_img[tag_end + 1..];
    }
    out.push_str(rest);
    out
}

fn sanitize_html(raw_html: &str) -> String {
    let mut builder = Builder::default();

    let extra_tags = [
        "input",
        "section",
        "details",
        "summary",
        "kbd",
        "mark",
        "picture",
        "source",
        "figure",
        "figcaption",
    ];
    builder.add_tags(extra_tags);

    builder.add_generic_attributes(["id", "class", "title", "dir", "lang", "align"]);
    builder.add_tag_attributes("input", ["type", "checked", "disabled"]);
    builder.add_tag_attributes("span", ["data-math-style"]);
    builder.add_tag_attributes("code", ["data-math-style"]);
    builder.add_tag_attributes("pre", ["lang"]);
    builder.add_tag_attributes("a", ["data-footnote-ref", "data-footnote-backref", "aria-label"]);
    builder.add_tag_attributes("img", ["src", "alt", "width", "height", "loading"]);
    builder.add_tag_attributes("source", ["srcset", "media", "type"]);
    builder.add_tag_attributes("details", ["open"]);
    builder.add_tag_attributes("td", ["colspan", "rowspan"]);
    builder.add_tag_attributes("th", ["colspan", "rowspan", "scope"]);

    let mut schemes: HashSet<&str> = HashSet::from(["http", "https", "mailto", "folio-local", "data"]);
    schemes.insert("tel");
    builder.url_schemes(schemes);
    builder.url_relative(UrlRelative::PassThrough);
    builder.link_rel(Some("noopener noreferrer"));

    builder.clean(raw_html).to_string()
}

pub fn render_markdown_file(path: &Path) -> Result<RenderedDocument, String> {
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let content = std::fs::read_to_string(&canonical)
        .map_err(|e| format!("Datei konnte nicht gelesen werden ({}): {e}", canonical.display()))?;

    let parent_dir = canonical
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("/"));

    let file_name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Untitled.md".to_string());

    let lines = content.lines().count();
    let words = content.split_whitespace().count();
    let reading_minutes = (words / 220).max(1);

    let arena = Arena::new();
    let options = comrak_options();
    let root = parse_document(&arena, &content, &options);

    let mut outline = Vec::new();
    let mut frontmatter = Vec::new();
    rewrite_ast(root, &parent_dir, &mut outline, &mut frontmatter);

    let mut html_bytes = Vec::new();
    format_html(root, &options, &mut html_bytes)
        .map_err(|e| format!("Markdown-Rendering fehlgeschlagen: {e}"))?;
    let html_out = String::from_utf8_lossy(&html_bytes).into_owned();

    let with_ids = inject_heading_ids(&html_out, &outline);
    let with_images = rewrite_raw_html_img_srcs(&with_ids, &parent_dir);
    let safe_html = sanitize_html(&with_images);

    let title = frontmatter
        .iter()
        .find(|e| e.key.eq_ignore_ascii_case("title"))
        .map(|e| e.value.clone())
        .or_else(|| outline.iter().find(|h| h.level == 1).map(|h| h.text.clone()))
        .unwrap_or_else(|| {
            canonical
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| file_name.clone())
        });

    Ok(RenderedDocument {
        path: canonical.to_string_lossy().into_owned(),
        file_name,
        parent_dir: parent_dir.to_string_lossy().into_owned(),
        title,
        html: safe_html,
        outline,
        frontmatter,
        stats: DocumentStats {
            words,
            lines,
            reading_minutes,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_gfm_outline_frontmatter_and_sanitizes_xss() {
        let dir = std::env::temp_dir();
        let test_file = dir.join("folio_unit_test.md");
        let md = r#"---
title: Test Doc
author: Tester
---

# Heading One

Paragraph with $x^2$ and ![pic](./img.png).

> [!NOTE]
> Important info

- [x] Done

<script>alert('xss')</script>

## Heading Two
"#;
        std::fs::write(&test_file, md).unwrap();
        let doc = render_markdown_file(&test_file).unwrap();
        let _ = std::fs::remove_file(&test_file);

        assert_eq!(doc.title, "Test Doc");
        assert_eq!(doc.frontmatter.len(), 2);
        assert_eq!(doc.outline.len(), 2);
        assert_eq!(doc.outline[0].id, "heading-one");
        assert_eq!(doc.outline[1].id, "heading-two");
        assert!(doc.html.contains("id=\"heading-one\""));
        assert!(doc.html.contains("folio-local://localhost/"));
        assert!(doc.html.contains("data-math-style=\"inline\""));
        assert!(doc.html.contains("markdown-alert"));
        assert!(doc.html.contains("type=\"checkbox\""));
        assert!(!doc.html.contains("<script>"));
    }
}
