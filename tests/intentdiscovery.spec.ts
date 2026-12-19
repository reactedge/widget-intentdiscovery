import {expect, test, type Locator, type Page, type Route} from "@playwright/test";
import defaults from "../public/default.json" with {type: "json"};

const contract = {
    ...defaults,
    data: {
        ...defaults.data,
        enabledCategories: ["jackets"],
        attributeExcludedInLayer: ["sale"],
        attributeOrder: ["color", "size", "price"],
        labelMap: {...defaults.data.labelMap, color: "Preferred shade"},
    },
};
const needs = "I need a lightweight jacket for running in the rain.";
const suggestions = [
    {sku: "storm", match: 96, reason: "Waterproof and lightweight."},
    {sku: "trail", match: 82, reason: "Breathable for longer runs."},
];

function product(sku: string, name: string, value: number) {
    return {
        sku, name, color: "11", small_image: {url: "/test/" + sku + ".svg"},
        url_rewrites: [{url: sku + ".html"}],
        price_range: {minimum_price: {final_price: {value, currency: "GBP"}}},
    };
}
const items = [product("storm", "Storm Jacket", 65), product("trail", "Trail Jacket", 45)];

function attribute(code: string, label: string, values: [string, string, number][]) {
    return {
        attribute_code: code, label, count: values.length,
        options: values.map(([value, label, count]) => ({value, label, count})),
    };
}

function attributes(blue: boolean) {
    return [
        attribute("sale", "Sale", [["1", "Yes", 20]]),
        attribute("material", "Material", [["31", "Cotton", 15]]),
        attribute("price", "Price", [["0_50", "0-50", 20], ["50_100", "50-100", 40]]),
        attribute("size", "Size", [["21", "Small", blue ? 3 : 24], ["22", "Large", blue ? 15 : 36]]),
        attribute("color", "Color", [["11", "Blue", 18], ["12", "Red", 42]]),
        attribute("pattern", "Pattern", [["41", "Plain", 40]]),
    ];
}

let queries: unknown[];

async function magento(route: Route) {
    const {query, variables} = route.request().postDataJSON();
    queries.push({query, variables});
    if (query.includes("MagentoCategories")) {
        const category = {id: 42, name: "Jackets", children: []};
        return route.fulfill({json: {data: {categories: {items: [category]}}}});
    }
    const blue = variables.filter.color?.eq === "11";
    const products = query.includes("GetIntentProducts") ? {items} :
        {total_count: blue ? 18 : 60, aggregations: attributes(blue)};
    await route.fulfill({json: {data: {products}}});
}

async function installRoutes(page: Page) {
    await page.route("**/test/graphql", magento);
    await page.route("**/test/v1/intent/interpret", route => route.fulfill({
        json: {filters: [{attribute: "color", value: "11"}]},
    }));
    await page.route("**/test/v1/intent/suggest", route => route.fulfill({json: {suggestions}}));
    await page.route("**/test/*.svg", route => route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>',
    }));
}

// Use the public four-argument mount API. The local demo passes runtime in the bootstrap slot.
async function mount(page: Page, category = "jackets") {
    await page.waitForFunction(() => "ReactEdge_intentdiscovery" in window);
    await page.evaluate(({contract, category}) => {
        const api = (window as unknown as {ReactEdge_intentdiscovery: {
            mount(el: HTMLElement, contract: unknown, bootstrap: unknown, runtime: unknown): void;
        }}).ReactEdge_intentdiscovery;
        const host = document.createElement("intentdiscovery-widget");
        host.id = "test-" + category;
        document.body.prepend(host);
        window.addEventListener("reactedge:widget-rendered", event => {
            host.dataset.rendered = (event as CustomEvent).detail.widget;
        }, {once: true});
        api.mount(host, contract, null, {
            context: {category, storeCode: "default"},
            integrations: {
                magentoGraphql: {api: location.origin + "/test/graphql"},
                intentApi: {baseUrl: location.origin + "/test"},
            },
        });
    }, {contract, category});
    return page.locator("#test-" + category);
}

let widget: Locator;
let input: Locator;
let results: Locator;
let cards: Locator;

test.use({locale: "en-GB"});
test.beforeEach(async ({page}, info) => {
    queries = [];
    await installRoutes(page);
    if (info.project.name === "local") {
        await page.route("/?reactedge_debug=eager", async route => {
            const response = await route.fetch();
            const head = (await response.text()).split("<body>")[0];
            await route.fulfill({response, body: head +
                '<body><script type="module" src="/api/runtime-widget.tsx"></script></body></html>'});
        });
    }
    await page.goto("/?reactedge_debug=eager");
    widget = await mount(page);
    input = widget.getByRole("textbox");
    results = widget.getByRole("region", {name: "AI suggestions"});
    cards = results.locator('[data-role="recommendation"]');
    await expect(input).toBeVisible();
});

function tile(code: string) {
    return widget.locator('[data-intent-card="' + code + '"]');
}

async function selectBlue() {
    await tile("color").click();
    await widget.locator('[data-intent-option="Blue"]').click();
    await expect(tile("color")).toContainText("Blue");
}

async function ask() {
    await input.fill(needs);
    await widget.getByRole("button", {name: "Suggest Products"}).click();
}

async function showAllProducts() {
    await ask();
    await results.getByRole("button", {name: "View all"}).click();
    await expect(cards).toHaveCount(2);
}

test("Display the product discovery experience only for categories enabled in the contract.", async ({page}) => {
    await expect(widget).toHaveAttribute("data-rendered", "intentdiscovery");
    const disabled = await mount(page, "footwear");
    await expect(disabled.locator(".intent-widget-container")).toBeAttached();
    await expect(disabled.locator(".intent-widget-container")).toBeEmpty();
    await expect(disabled.getByRole("textbox")).toHaveCount(0);
    await expect(disabled).not.toHaveAttribute("data-rendered", "intentdiscovery");
});

test("Retrieve the available product attributes for the current Magento category.", async () => {
    expect(queries).toContainEqual(expect.objectContaining({
        query: expect.stringContaining("MagentoCategories"), variables: {filter: {url_key: {eq: "jackets"}}},
    }));
    expect(queries).toContainEqual(expect.objectContaining({
        query: expect.stringContaining("aggregations"), variables: {filter: {category_id: {in: ["42"]}}},
    }));
    await expect(tile("size")).toBeVisible();
});

test("Allow integrators to exclude product attributes from the discovery experience through the contract.", async () => {
    await widget.getByRole("button", {name: "View all"}).click();
    await expect(tile("pattern")).toBeVisible();
    await expect(tile("sale")).toHaveCount(0);
});

test("Display product attributes in the preferred order defined in the contract.", async () => {
    await expect(widget.locator("[data-intent-card]")).toHaveText(["Preferred shade", "Size", "Price"]);
});

test("Display customised attribute labels when provided in the contract.", async () => {
    await expect(tile("color")).toHaveText("Preferred shade");
});

test("Allow shoppers to describe their purchasing needs in their own words.", async () => {
    await input.fill(needs);
    await expect(input).toHaveValue(needs);
});

test("Allow shoppers to explore the available product attributes.", async () => {
    await tile("color").click();
    await expect(widget.getByText("Red (42)")).toBeVisible();
    await tile("size").click();
    await expect(widget.getByText("Large (36)")).toBeVisible();
    await expect(widget.getByText("Red (42)")).toBeHidden();
});

test("Allow shoppers to select their preferred values for individual product attributes.", async () => {
    await selectBlue();
    await tile("size").click();
    await widget.locator('[data-intent-option="Large"]').click();
    await expect(tile("size")).toContainText("Large");
    await expect(tile("color")).toContainText("Blue");
});

test("Allow shoppers to refine their preferred price range when the price attribute is available.", async ({page}) => {
    await tile("price").click();
    await widget.getByText("£0.00 - £50.00").click();
    await widget.getByText("£50.00 - £100.00").click();
    await expect(widget.locator('input[value="50_100"]')).toBeChecked();
    const interpretation = page.waitForRequest("**/test/v1/intent/interpret");
    await ask();
    expect((await interpretation).postDataJSON().intent.signals.price).toEqual({"50-100": 1});
});

test("Update the available product attributes according to the shopper's current selections.", async () => {
    await tile("size").click();
    await expect(widget.getByText("Small (24)")).toBeVisible();
    await selectBlue();
    await tile("size").click();
    await expect(widget.getByText("Small (3)")).toBeVisible();
});

test("Allow shoppers to expand and collapse the list of available product attributes.", async () => {
    await expect(tile("pattern")).toBeHidden();
    await widget.getByRole("button", {name: "View all"}).click();
    await expect(tile("pattern")).toBeVisible();
    await widget.getByRole("button", {name: "Show less"}).click();
    await expect(tile("pattern")).toBeHidden();
    await expect(tile("color")).toBeVisible();
});

test("Allow shoppers to reuse their previous product preferences within the same category.", async ({page}) => {
    await selectBlue();
    await page.reload();
    widget = await mount(page);
    await expect(tile("color")).toContainText("Blue");
    await tile("color").click();
    await expect(widget.locator('[data-intent-option="Blue"] input')).toBeChecked();
});

test("Allow shoppers to request AI-assisted product recommendations based on their expressed needs and selected preferences.", async ({page}) => {
    await selectBlue();
    const interpretation = page.waitForRequest("**/test/v1/intent/interpret");
    const suggestion = page.waitForRequest("**/test/v1/intent/suggest");
    await ask();
    expect((await interpretation).postDataJSON().intent).toMatchObject({text: needs, signals: {color: {Blue: 1}}});
    expect((await suggestion).postDataJSON()).toMatchObject({
        intent: {signals: {color: {Blue: 1}}},
        products: items.map(({sku}) => ({sku})),
    });
    await expect(results).toBeVisible();
});

test("Indicate when product recommendations are being prepared.", async ({page}) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/test/v1/intent/suggest", async route => {
        await pending;
        await route.fallback();
    });
    await ask();
    const searching = widget.getByText("Searching your best match…");
    try {
        await expect(searching).toBeVisible();
    } finally {
        release();
    }
    await expect(results).toBeVisible();
    await expect(searching).toBeHidden();
});

test("Display recommended products with their names, images and prices when available.", async () => {
    await showAllProducts();
    for (const item of items) {
        const card = cards.filter({hasText: item.name});
        await expect(card.getByText(item.name)).toBeVisible();
        const image = card.getByRole("img", {name: item.name});
        await expect(image).toHaveAttribute("src", item.small_image.url);
        await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        await expect(card.getByText("£" + item.price_range.minimum_price.final_price.value)).toBeVisible();
    }
});

test("Display the match percentage and explanation supplied for each recommended product.", async () => {
    await showAllProducts();
    for (const suggestion of suggestions) {
        const card = results.locator('a[href="/' + suggestion.sku + '.html"]');
        await expect(card.getByText(suggestion.match + "% match")).toBeVisible();
        await expect(card.getByText(suggestion.reason)).toBeVisible();
    }
});

test("Allow shoppers to expand and collapse the list of recommended products.", async () => {
    await ask();
    await expect(cards).toHaveCount(1);
    await results.getByRole("button", {name: "View all"}).click();
    await expect(cards.nth(1)).toContainText("Trail Jacket");
    await results.getByRole("button", {name: "Show less"}).click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Storm Jacket");
});

test("Allow shoppers to visit the corresponding product page when a product URL is available.", async ({page}) => {
    await page.route("**/storm.html", route => route.fulfill({contentType: "text/html", body: "Storm Jacket"}));
    await ask();
    await results.getByRole("link", {name: "Storm Jacket"}).click();
    await expect(page).toHaveURL("/storm.html");
});

test("Supply existing product recommendations when requested by another component.", async ({page}) => {
    await ask();
    await expect(results).toBeVisible();
    const response = await page.evaluate(() => new Promise<unknown>(resolve => {
        window.addEventListener("reactedge:recommendations", event => {
            resolve((event as CustomEvent).detail.recommendations);
        }, {once: true});
        window.dispatchEvent(new CustomEvent("reactedge:request-recommendations"));
    }));
    expect(response).toMatchObject(suggestions);
});
