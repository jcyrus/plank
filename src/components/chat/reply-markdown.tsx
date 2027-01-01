"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/*
 * What the model writes may repeat text from a task or page, so nothing in it is trusted. HTML shows as the characters
 * it is made of, images are never loaded, and a link always shows where it goes.
 */

function Address({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all">
      {href}
    </a>
  );
}
const isAddress = (href: unknown): href is string => typeof href === "string" && /^(https?:\/\/|mailto:)/i.test(href);

const components: Components = {
  a: ({ href, children }) => {
    if (!isAddress(href)) return <>{children}</>;
    return children === href ? (
      <Address href={href} />
    ) : (
      <>
        {children} (<Address href={href} />)
      </>
    );
  },
  img: ({ src, alt }) => (
    <>
      {alt || "Image"}
      {isAddress(src) && (
        <>
          {" "}
          (<Address href={src} />)
        </>
      )}
    </>
  ),
};

export default function ReplyMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
