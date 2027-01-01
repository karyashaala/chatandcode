import type { SVGProps } from "react";

import { CHATANDCODE_WORDMARK_PATH } from "./t3WordmarkPath";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="20 17 94 94" xmlns="http://www.w3.org/2000/svg">
      <path d={CHATANDCODE_WORDMARK_PATH} fill="currentColor" />
    </svg>
  );
}
