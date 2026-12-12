import { useState } from "react";

const placeholder = "/images/product-placeholder.svg";

export function ProductImage({
  imageUrl,
  name,
  className,
}: {
  imageUrl: string | null | undefined;
  name: string;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const uploadedImageUrl = imageUrl && imageUrl !== failedUrl ? imageUrl : null;

  return (
    <img
      src={uploadedImageUrl ?? placeholder}
      alt={uploadedImageUrl ? `${name} product image` : `${name} placeholder image`}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (imageUrl) setFailedUrl(imageUrl);
      }}
    />
  );
}
