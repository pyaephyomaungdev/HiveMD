import { useCallback, type ChangeEvent } from "react";
import type { VaultAssetResult } from "@/data/types";

export interface UseVaultImageUploadOptions {
  activePath: string | null;
  uploadVaultAsset: (
    filename: string,
    mimeType: string,
    dataBase64: string
  ) => Promise<VaultAssetResult>;
  insertSnippet: (snippet: string) => void;
  setStatusError: (message: string | null) => void;
  setStatusNotice: (message: string | null) => void;
}

/** Uploads a pasted or picked image to the vault and embeds it in the note. */
export function useVaultImageUpload({
  activePath,
  uploadVaultAsset,
  insertSnippet,
  setStatusError,
  setStatusNotice,
}: UseVaultImageUploadOptions) {
  const handleImageFileUpload = useCallback(
    async (file: File) => {
      if (!activePath) return;
      setStatusError(null);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(new Error("Failed to read image"));
          reader.readAsDataURL(file);
        });
        const uploaded = await uploadVaultAsset(
          file.name || "pasted-image.png",
          file.type || "image/png",
          dataUrl
        );
        const alt = file.name.replace(/\.[^.]+$/, "") || "image";
        insertSnippet(`![${alt}](${uploaded.url})`);
        setStatusNotice(`Attached ${uploaded.relPath}`);
      } catch (err) {
        setStatusError(
          err instanceof Error ? err.message : "Failed to upload image"
        );
      }
    },
    [activePath, insertSnippet, setStatusError, setStatusNotice, uploadVaultAsset]
  );

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void handleImageFileUpload(file);
    }
  };

  return { handleImageFileUpload, handleFileInputChange };
}
