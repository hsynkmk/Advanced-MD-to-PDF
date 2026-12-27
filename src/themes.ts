/**
 * Built-in themes. This is the single place a theme is defined: the preview
 * toolbar, export prompts and front matter all read this list. (The settings
 * schema in package.json repeats the names; a test keeps the two in step.)
 */

export type ThemeName = 'github-light' | 'github-dark' | 'academic' | 'modern-report' | 'compact';

export interface ThemeInfo {
  label: string;
  description: string;
  colorScheme: 'light' | 'dark';
  /**
   * Paper colour. Chrome leaves the page-margin area unpainted unless @page has a
   * background, and custom properties do not reach the @page context.
   */
  pageBackground: string;
  /** Mermaid theme used when `mermaid.theme` is 'auto'. */
  mermaid: string;
  /** CSS custom properties. */
  vars: string;
  /** Extra rules applied after the base stylesheet. */
  css: string;
}

export const THEME_INFO: Record<ThemeName, ThemeInfo> = {
  'github-light': {
    label: 'GitHub Light',
    description: 'GitHub light theme (default)',
    colorScheme: 'light',
    pageBackground: '#ffffff',
    mermaid: 'default',
    vars: `
:root {
  --color-fg-default: #24292f;
  --color-fg-muted: #57606a;
  --color-fg-subtle: #6e7781;
  --color-canvas-default: #ffffff;
  --color-canvas-subtle: #f6f8fa;
  --color-border-default: #d0d7de;
  --color-border-muted: #d8dee4;
  --color-accent-fg: #0969da;
  --color-neutral-muted: rgba(175, 184, 193, 0.2);
  --color-mark-bg: #fff8c5;
  --color-note: #0969da;
  --color-tip: #1a7f37;
  --color-warning: #9a6700;
  --color-severe: #bc4c00;
  --color-caution: #d1242f;
  --color-important: #8250df;
  --font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --font-family-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --body-font-size: 14px;
}`,
    css: ``,
  },
  'github-dark': {
    label: 'GitHub Dark',
    description: 'GitHub dark theme',
    colorScheme: 'dark',
    pageBackground: '#0d1117',
    mermaid: 'dark',
    vars: `
:root {
  --color-fg-default: #c9d1d9;
  --color-fg-muted: #8b949e;
  --color-fg-subtle: #6e7681;
  --color-canvas-default: #0d1117;
  --color-canvas-subtle: #161b22;
  --color-border-default: #30363d;
  --color-border-muted: #21262d;
  --color-accent-fg: #58a6ff;
  --color-neutral-muted: rgba(110, 118, 129, 0.4);
  --color-mark-bg: rgba(187, 128, 9, 0.25);
  --color-note: #1f6feb;
  --color-tip: #238636;
  --color-warning: #9e6a03;
  --color-severe: #db6d28;
  --color-caution: #f85149;
  --color-important: #8957e5;
  --font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --font-family-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --body-font-size: 14px;
}`,
    css: ``,
  },
  'academic': {
    label: 'Academic',
    description: 'Clean serif theme for papers and reports',
    colorScheme: 'light',
    pageBackground: '#ffffff',
    mermaid: 'neutral',
    vars: `
:root {
  --color-fg-default: #1a1a1a;
  --color-fg-muted: #555555;
  --color-fg-subtle: #777777;
  --color-canvas-default: #ffffff;
  --color-canvas-subtle: #f4f4f4;
  --color-border-default: #cccccc;
  --color-border-muted: #dddddd;
  --color-accent-fg: #00529b;
  --color-neutral-muted: rgba(0, 0, 0, 0.06);
  --color-mark-bg: #fff3b0;
  --color-note: #00529b;
  --color-tip: #1a7f37;
  --color-warning: #9a6700;
  --color-severe: #bc4c00;
  --color-caution: #c0392b;
  --color-important: #6a3d9a;
  --font-family: Georgia, "Times New Roman", "Liberation Serif", serif;
  --font-family-mono: "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --body-font-size: 12pt;
}`,
    css: `.theme-academic p { text-align: justify; }`,
  },
  'modern-report': {
    label: 'Modern Report',
    description: 'Navy headings and strong table headers, for business reports',
    colorScheme: 'light',
    pageBackground: '#ffffff',
    mermaid: 'default',
    vars: `
:root {
  --color-fg-default: #1f2937;
  --color-fg-muted: #4b5563;
  --color-fg-subtle: #6e7781;
  --color-canvas-default: #ffffff;
  --color-canvas-subtle: #f3f6fa;
  --color-border-default: #cbd5e1;
  --color-border-muted: #e2e8f0;
  --color-accent-fg: #1d4ed8;
  --color-neutral-muted: rgba(175, 184, 193, 0.2);
  --color-mark-bg: #fff8c5;
  --color-note: #0969da;
  --color-tip: #1a7f37;
  --color-warning: #9a6700;
  --color-severe: #bc4c00;
  --color-caution: #d1242f;
  --color-important: #8250df;
  --font-family: "Segoe UI", Inter, "Helvetica Neue", Roboto, Arial, sans-serif;
  --font-family-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --body-font-size: 14px;
}`,
    css: `
h1, h2, h3, h4 { color: #1e3a5f; }
h1 { font-size: 2.1em; border-bottom: 3px solid #1d4ed8; }
h2 { border-bottom-color: #cbd5e1; }
table th { background-color: #1e3a5f; color: #ffffff; border-color: #1e3a5f; }
table th code { color: inherit; background-color: rgba(255, 255, 255, 0.18); }
blockquote { border-left-color: #1d4ed8; }
`,
  },
  'compact': {
    label: 'Compact',
    description: 'Small type and tight spacing, to fit more on each page',
    colorScheme: 'light',
    pageBackground: '#ffffff',
    mermaid: 'default',
    vars: `
:root {
  --color-fg-default: #24292f;
  --color-fg-muted: #57606a;
  --color-fg-subtle: #6e7781;
  --color-canvas-default: #ffffff;
  --color-canvas-subtle: #f6f8fa;
  --color-border-default: #d0d7de;
  --color-border-muted: #d8dee4;
  --color-accent-fg: #0969da;
  --color-neutral-muted: rgba(175, 184, 193, 0.2);
  --color-mark-bg: #fff8c5;
  --color-note: #0969da;
  --color-tip: #1a7f37;
  --color-warning: #9a6700;
  --color-severe: #bc4c00;
  --color-caution: #d1242f;
  --color-important: #8250df;
  --font-family: "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-family-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --body-font-size: 11.5px;
}`,
    css: `
body { line-height: 1.38; }
h1, h2, h3, h4, h5, h6 { margin-top: 14px; margin-bottom: 7px; }
h1 { font-size: 1.7em; }
h2 { font-size: 1.35em; }
h3 { font-size: 1.15em; }
p, ul, ol, pre, table, blockquote, details, .markdown-alert, .mermaid { margin-bottom: 8px; }
li > p { margin-top: 6px; }
pre { font-size: 10px; padding: 7px 9px; }
table { font-size: 10.5px; }
table th, table td { padding: 3px 7px; }
`,
  },
};

export const THEMES = Object.keys(THEME_INFO) as readonly ThemeName[];

/** Theme details, falling back to the default theme for unknown names. */
export function themeInfo(name: string): ThemeInfo {
  return THEME_INFO[name as ThemeName] ?? THEME_INFO['github-light'];
}
