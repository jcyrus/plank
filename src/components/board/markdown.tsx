import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const components: Components = {
  // An unsafe address arrives here empty, which leaves plain text.
  a: ({ href, children }) =>
    href?.startsWith("#") ? (
      // A footnote, which jumps within the panel.
      <a href={href}>{children}</a>
    ) : href ? (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      children
    ),
  // A remote image would tell its host who opened the task, so show a link instead.
  img: ({ src, alt }) =>
    typeof src === "string" && src ? (
      <a href={src} target="_blank" rel="noopener noreferrer nofollow">
        {alt || "Image"}
      </a>
    ) : null,
};

/**
 * `id` keeps footnotes in one text apart from those in another on the same page.
 * Rendered on the server. Raw HTML is dropped and unsafe link protocols are removed.
 */
export function Markdown({ id, children }: { id: string; children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} remarkRehypeOptions={{ clobberPrefix: `${id}-` }} skipHtml>
        {children}
      </ReactMarkdown>
    </div>
  );
}
