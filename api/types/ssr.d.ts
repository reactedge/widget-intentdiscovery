import type { ReactElement } from "react";

export interface PreviewProps {
    contract: unknown;
    runtime: {
        integrations: { magentoGraphql: { api: string }; intentApi: { baseUrl: string } };
        context: { storeCode: string; category: string };
    };
    bootstrap: {
        categoryData: { name: string } | null;
        layeredData: {
            totalCount: number;
            attributes: Array<{ code: string; label: string }> | null;
        } | null;
    };
}

export declare function WidgetComponent(props: PreviewProps): ReactElement;
