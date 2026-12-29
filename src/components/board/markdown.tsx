import { imageId } from "@/lib/media";
import { MediaButton } from "./media-viewer";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

function components(images?: string[]): Components {
  return {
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
    img: ({ src, alt }) => {
      const file = typeof src === "string" && imageId(src);
      if (file && images) {
        return images.includes(file) ? <MediaButton inline id={file} name={alt || "Image"} /> : <span>Image unavailable</span>;
      }
      return typeof src === "string" && src ? (
        <a href={src} target="_blank" rel="noopener noreferrer nofollow">
          {alt || "Image"}
        </a>
      ) : null;
    },
  };
}

/**
 * `id` keeps footnotes in one text apart from those in another on the same page.
 * Rendered on the server. Raw HTML is dropped and unsafe link protocols are removed.
 */
export function Markdown({ id, children, images }: { id: string; children: string; images?: string[] }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components(images)} remarkRehypeOptions={{ clobberPrefix: `${id}-` }} skipHtml>
        {children}
      </ReactMarkdown>
    </div>
  );
}
