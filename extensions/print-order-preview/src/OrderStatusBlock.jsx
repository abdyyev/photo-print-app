import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const reference = shopify.target.value.attributes?.find(attribute => attribute.key === "Print reference")?.value;
  const [url, setUrl] = useState(null);

  useEffect(() => {
    if (!reference) return;
    let active = true;
    async function load() {
      try {
        const token = await shopify.sessionToken.get();
        const response = await fetch(`https://photo-print-app-nmk9.onrender.com/customer-preview?reference=${encodeURIComponent(reference)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (response.status === 404 || response.status === 401) return;
        if (!response.ok) throw new Error(`Preview request failed: ${response.status}`);
        const data = await response.json();
        if (active) setUrl(data.url);
      } catch (error) {
        console.error("Could not load print preview:", error);
      }
    }
    load();
    return () => { active = false; };
  }, [reference]);

  if (!url) return null;
  return <s-stack direction="inline" gap="small"><s-product-thumbnail src={url} alt={shopify.i18n.translate("preview")} /><s-text>{shopify.i18n.translate("preview")}</s-text></s-stack>;
}
