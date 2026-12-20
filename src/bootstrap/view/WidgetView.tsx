import type { PreviewProps } from "../../../api/types/ssr.js";
import { readWidgetConfig } from "../config/Config.ts";
import { resolveIntentCategory } from "../../lib/category.ts";

export function WidgetView({ contract, runtime, bootstrap }: PreviewProps) {
    const { data } = readWidgetConfig(contract, bootstrap, runtime);
    const category = resolveIntentCategory(runtime.context.category, data.enabledCategories);
    if (!category || !bootstrap?.categoryData || !bootstrap.layeredData) return null;

    const { attributes, totalCount } = bootstrap.layeredData;
    return (
        <section className="intent-widget-container">
            <h2>{bootstrap.categoryData.name} ({totalCount})</h2>
            {attributes?.length ? (
                <ul>
                    {attributes.map(({ code, label }) => (
                        <li key={code}>{data.labelMap?.[code] ?? label}</li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}
