import { readdirSync } from "node:fs";
import { defineConfig } from "vitepress";

const repository = "https://github.com/sya-ri/crafleet";
const sources = `${repository}/blob/master/`;
const notes = readdirSync(new URL("../releases/", import.meta.url))
    .filter((file) => /^v\d+\.\d+\.\d+\.md$/.test(file))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
    .map((file) => ({
        text: file.slice(1, -3),
        link: `/releases/${file.slice(0, -3)}`,
    }));

// The release index and migration guide include files from the repository root.
function siteLink(href: string, page: string) {
    const rootFile = page === "releases/index.md" || page === "deprecations.md";
    const url = new URL(href, rootFile ? sources : `${sources}docs/${page}`);
    if (!url.href.startsWith(sources)) return href;
    const file = url.href.slice(sources.length).split("#")[0];
    if (file === "CHANGELOG.md") return `/releases/${url.hash}`;
    if (file === "DEPRECATION.md") return `/deprecations.md${url.hash}`;
    if (file === "docs/README.md") return `/${url.hash}`;
    if (file?.startsWith("docs/") && file.endsWith(".md")) {
        return file.slice("docs".length) + url.hash;
    }
    return url.href;
}

export default defineConfig({
    title: "Crafleet",
    description:
        "Run Paper servers and Velocity proxies from the command line.",
    lang: "en-US",
    rewrites: { "README.md": "index.md" },
    head: [["link", { rel: "icon", href: "/logo.svg", type: "image/svg+xml" }]],
    themeConfig: {
        logo: "/logo.svg",
        search: { provider: "local" },
        outline: { level: [2, 3], label: "On this page" },
        nav: [
            { text: "Guides", link: "/getting-started" },
            { text: "Settings", link: "/settings" },
            {
                text: "Releases",
                link: "/releases/",
                activeMatch: "^/releases/",
            },
        ],
        socialLinks: [{ icon: "github", link: repository }],
        sidebar: {
            "/releases/": [
                { text: "Changelog", link: "/releases/" },
                { text: "Deprecations", link: "/deprecations" },
                { text: "Release notes", items: notes },
            ],
            "/": [
                {
                    text: "Getting started",
                    items: [
                        { text: "Overview", link: "/" },
                        {
                            text: "Create or import a server",
                            link: "/getting-started",
                        },
                    ],
                },
                {
                    text: "Server management",
                    items: [
                        { text: "Server operations", link: "/operations" },
                        { text: "Deployments", link: "/deployments" },
                        { text: "Console", link: "/console" },
                        { text: "Files and secrets", link: "/files" },
                        { text: "Workspaces", link: "/workspaces" },
                    ],
                },
                {
                    text: "Data protection",
                    items: [
                        { text: "Backups and restores", link: "/backups" },
                        { text: "PostgreSQL", link: "/postgresql-backup" },
                        { text: "Interrupted operations", link: "/recovery" },
                    ],
                },
                {
                    text: "Reference",
                    items: [
                        { text: "Runtime settings", link: "/settings" },
                        { text: "Automation and JSON", link: "/automation" },
                        { text: "Deprecations", link: "/deprecations" },
                    ],
                },
                {
                    text: "Contributing",
                    items: [
                        { text: "Development", link: "/development" },
                        { text: "Publishing a release", link: "/releasing" },
                    ],
                },
            ],
        },
    },
    transformPageData(page) {
        if (page.relativePath === "index.md") {
            page.frontmatter.aside = false;
            page.frontmatter.pageClass = "overview";
            page.title = "Crafleet documentation";
            page.titleTemplate = false;
        }
        if (page.relativePath === "releases/index.md")
            page.frontmatter.outline = 2;
    },
    markdown: {
        config(md) {
            // Resolve shared GitHub and npm documents before VitePress checks links.
            const render = md.renderer.rules.link_open;
            if (!render)
                throw new Error("Expected the VitePress link renderer.");
            md.renderer.rules.link_open = (
                tokens,
                index,
                options,
                env,
                self,
            ) => {
                const token = tokens[index];
                const href = token?.attrGet("href");
                if (token && href && !href.startsWith("#")) {
                    token.attrSet("href", siteLink(href, env.relativePath));
                }
                return render(tokens, index, options, env, self);
            };
        },
    },
});
