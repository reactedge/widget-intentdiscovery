import { renderToString } from 'react-dom/server';
import type { ReactEdgeRuntimeConfig } from "../config/Config.ts";
import { WidgetComponent } from "../widget-ssr-component.tsx";
import type { MagentoLayeredNavigation } from "../../types/domain/layered-data.types.ts"
import type { CategoryData } from "../../types/infra/magento/category.types.ts";

export interface BootstrapData {
    categoryData: CategoryData | null
    layeredData: MagentoLayeredNavigation | null
}

export const renderHtml = (config: unknown, runtime: ReactEdgeRuntimeConfig, bootstrap: BootstrapData): string => {
    return renderToString(
        <WidgetComponent contract={config} runtime={runtime} bootstrap={bootstrap} />
    );
};

export { buildBootstrap } from './bootstrap';

export { loadRuntime } from './bootstrap';