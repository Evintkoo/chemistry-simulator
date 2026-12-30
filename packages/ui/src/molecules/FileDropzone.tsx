import type { FileDropzoneProps } from "@bstudio/contracts";
import { useRef } from "react";
import { Button } from "../atoms/Button.tsx";
import { Text } from "../atoms/Text.tsx";
import "./molecules.css";

export function FileDropzone(p: FileDropzoneProps) {
  const input = useRef<HTMLInputElement>(null);

  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (p.disabled || file === undefined) return;
    if (files !== null && files.length > 1) p.onReject("multiple");
    else if (!p.accept.some((ext) => file.name.toLowerCase().endsWith(ext.toLowerCase()))) p.onReject("wrong_type");
    else if (file.size > p.maxBytes) p.onReject("too_large");
    else p.onFile(file);
  };

  return (
    <div
      className="ui-stack ui-drop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        take(e.dataTransfer.files);
      }}
    >
      <Button variant="secondary" disabled={p.disabled} onPress={() => input.current?.click()}>
        Choose file
      </Button>
      <Text muted>
        Or drop one file here. {p.accept.join(", ")}, at most {Math.floor(p.maxBytes / 1048576)} MiB.
      </Text>
      <input
        ref={input}
        type="file"
        hidden
        accept={p.accept.join(",")}
        disabled={p.disabled}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
