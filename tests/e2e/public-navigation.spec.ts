import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const expectedMainNavigation = [
  ["Plemená", "/plemena"],
  ["Šteniatka", "/steniatka"],
  ["Zdravie a starostlivosť", "/starostlivost"],
  ["Výcvik a aktivity", "/aktivity"],
  ["Služby pre psov", "/adresar"],
  ["Pomoc psom", "/pomoc-psom"],
  ["Podujatia", "/podujatia"],
  ["Recenzie a testy", "/recenzie"],
  ["Novinky", "/novinky"],
] as const;

const expectedSubmenus = {
  steniatka: [
    ["Pred kúpou psa", "/steniatka/pred-kupou-psa"],
    ["Výbava pre šteniatko", "/steniatka/vybava"],
    ["Výber plemena", "/steniatka/vyber-plemena"],
    ["Výber chovateľa", "/steniatka/vyber-chovatela"],
    ["Prvé dni doma", "/steniatka/prve-dni"],
    ["Socializácia", "/steniatka/socializacia"],
    ["Hygiena", "/steniatka/hygiena"],
    ["Kŕmenie", "/steniatka/krmenie"],
    ["Očkovanie a zdravie", "/steniatka/ockovanie-a-zdravie"],
    ["Výcvik šteniatka", "/steniatka/vycvik-steniatka"],
    ["Rast a vývoj", "/steniatka/rast-a-vyvoj"],
    ["Puberta", "/steniatka/puberta"],
  ],
  starostlivost: [
    ["Zdravie", "/starostlivost/zdravie"],
    ["Zdravotný kalendár psa", "/starostlivost/zdravotny-kalendar"],
    ["Psie kalkulačky", "/starostlivost/kalkulacky"],
    ["Výživa", "/starostlivost/vyziva"],
    ["Každodenná výchova", "/starostlivost/vycvik"],
    ["Správanie", "/starostlivost/spravanie"],
    ["Srsť a hygiena", "/starostlivost/srst-a-hygiena"],
    ["Psí senior", "/starostlivost/senior"],
  ],
  aktivity: [
    ["Psie športy", "/aktivity/psie-sporty"],
    ["Tréning", "/aktivity/trening"],
    ["Výlety so psom", "/aktivity/vylety-so-psom"],
    ["Dog-friendly miesta", "/aktivity/dog-friendly-miesta"],
    ["Dovolenka so psom", "/aktivity/dovolenka-so-psom"],
  ],
} as const;

const uxFoundationRoutes = [
  { path: "/starostlivost", navigation: "landing", firstContent: "[data-section-public-callout]", minGap: 0, maxGap: 0 },
  { path: "/starostlivost/vyziva", navigation: "compact", firstContent: "[data-section-public-topic-body]", minGap: 24, maxGap: 54 },
  { path: "/aktivity", navigation: "landing", firstContent: "[data-section-public-callout]", minGap: 0, maxGap: 0 },
  { path: "/aktivity/trening", navigation: "compact", firstContent: "[data-section-public-topic-body]", minGap: 24, maxGap: 54 },
  { path: "/steniatka", navigation: "landing", firstContent: "[data-section-public-callout]", minGap: 0, maxGap: 0 },
  { path: "/steniatka/pred-kupou-psa", navigation: "compact", firstContent: "[data-section-public-topic-body]", minGap: 24, maxGap: 54 },
] as const;

const compactHeaderPairs = [
  ["/steniatka", "/steniatka/pred-kupou-psa"],
  ["/starostlivost", "/starostlivost/vyziva"],
  ["/aktivity", "/aktivity/trening"],
] as const;

async function measuredBox(locator: Locator, label: string) {
  const value = await locator.boundingBox();
  expect(value, `${label}: element cannot be measured`).not.toBeNull();
  return value!;
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(1);
}

async function expectAxeClean(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
  const details = violations.map((item) => `${item.id} (${item.impact}): ${item.help}`).join("\n");
  expect(violations, `${label}: serious/critical Axe violations\n${details}`).toEqual([]);
}

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1700, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  await page.goto("/");
  await page.waitForFunction(() => Boolean((window as unknown as { __VINEXT_HYDRATED_AT?: number }).__VINEXT_HYDRATED_AT));
  await page.waitForTimeout(100);
});

test("public navigation keeps order and exposes only requested submenus", async ({ page, isMobile }) => {
  if (isMobile) await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
  const nav = page.locator(isMobile ? "#mobile-menu nav" : ".desktop-nav");
  const topLevelLinks = nav.locator(isMobile ? ".mobile-nav-parent > a" : ":scope > a, :scope > .nav-group > a");
  await expect(topLevelLinks).toHaveCount(expectedMainNavigation.length);
  await expect(topLevelLinks).toHaveText(expectedMainNavigation.map(([label]) => label));
  for (const [index, [, href]] of expectedMainNavigation.entries()) {
    await expect(topLevelLinks.nth(index)).toHaveAttribute("href", href);
  }
  await expect(nav.locator('a[href="/plemena"]')).toBeVisible();
  await expect(nav.locator(isMobile ? '.mobile-nav-group:has(> .mobile-nav-parent > a[href="/plemena"]) .mobile-submenu-toggle' : '.nav-group:has(> a[href="/plemena"])')).toHaveCount(0);

  for (const [id, children] of Object.entries(expectedSubmenus)) {
    const toggle = nav.locator(`[aria-controls="${isMobile ? "mobile" : "desktop"}-submenu-${id}"]`);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    if (isMobile) await toggle.click();
    else await toggle.dispatchEvent("click");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const submenu = nav.locator(`#${isMobile ? "mobile" : "desktop"}-submenu-${id}`);
    for (const [label, href] of children) await expect(submenu.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  }

  expect(await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>(".site-header")!;
    return header.scrollWidth <= header.clientWidth;
  })).toBe(true);
});

test("header brand stays collision-free from 390px through narrow desktop", async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 430, height: 844 },
    { width: 768, height: 900 },
    { width: 1024, height: 900 },
    { width: 1180, height: 900 },
    { width: 1280, height: 900 },
    { width: 1366, height: 900 },
    { width: 1440, height: 900 },
    { width: 1536, height: 900 },
    { width: 1600, height: 900 },
    { width: 1648, height: 900 },
    { width: 1700, height: 900 },
    { width: 1920, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/");

    const geometry = await page.evaluate(() => {
      const rect = (element: Element | null) => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || box.width === 0 || box.height === 0) return null;
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      };
      const intersects = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
        Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      const brand = rect(document.querySelector("[data-header-brand]"));
      const secondary = rect(document.querySelector("[data-header-secondary]"));
      const nav = rect(document.querySelector(".desktop-nav"));
      const actions = rect(document.querySelector(".header-actions"));
      const hamburger = rect(document.querySelector('button[aria-controls="mobile-menu"]'));
      const header = document.querySelector<HTMLElement>(".site-header")!;
      const navItems = Array.from(document.querySelectorAll(".desktop-nav > a, .desktop-nav > .nav-group")).map(rect).filter(Boolean) as Array<{ left: number; right: number; top: number; bottom: number }>;
      const actionItems = Array.from(document.querySelectorAll(".header-actions > a, .header-actions > button")).map(rect).filter(Boolean) as Array<{ left: number; right: number; top: number; bottom: number }>;
      const overlapsWithin = (items: Array<{ left: number; right: number; top: number; bottom: number }>) =>
        items.some((item, index) => index > 0 && item.left < items[index - 1].right - 0.5 && item.top < items[index - 1].bottom && item.bottom > items[index - 1].top);
      return {
        brand,
        secondary,
        nav,
        actions,
        hamburger,
        brandSecondaryOverlap: intersects(brand, secondary),
        brandNavOverlap: intersects(brand, nav),
        brandActionsOverlap: intersects(brand, actions),
        navActionsOverlap: intersects(nav, actions),
        brandHamburgerOverlap: intersects(brand, hamburger),
        navItemsOverlap: overlapsWithin(navItems),
        actionItemsOverlap: overlapsWithin(actionItems),
        navChildrenEscape: Boolean(nav && navItems.some((item) => item.left < nav.left - 1 || item.right > nav.right + 1)),
        actionsChildrenEscape: Boolean(actions && actionItems.some((item) => item.left < actions.left - 1 || item.right > actions.right + 1)),
        overflow: header.scrollWidth - header.clientWidth,
      };
    });

    expect(geometry.brand, `${viewport.width}px: brand missing`).not.toBeNull();
    expect(geometry.brandSecondaryOverlap, `${viewport.width}px: secondary text overlaps brand`).toBe(false);
    expect(geometry.brandNavOverlap, `${viewport.width}px: desktop nav overlaps brand`).toBe(false);
    expect(geometry.brandActionsOverlap, `${viewport.width}px: utility actions overlap brand`).toBe(false);
    expect(geometry.navActionsOverlap, `${viewport.width}px: utility actions overlap desktop navigation`).toBe(false);
    expect(geometry.brandHamburgerOverlap, `${viewport.width}px: hamburger overlaps brand`).toBe(false);
    expect(geometry.navItemsOverlap, `${viewport.width}px: top-level navigation items overlap`).toBe(false);
    expect(geometry.actionItemsOverlap, `${viewport.width}px: utility actions overlap each other`).toBe(false);
    expect(geometry.navChildrenEscape, `${viewport.width}px: navigation children escape their grid track`).toBe(false);
    expect(geometry.actionsChildrenEscape, `${viewport.width}px: utility children escape their grid track`).toBe(false);
    expect(geometry.overflow, `${viewport.width}px: header horizontal overflow`).toBeLessThanOrEqual(1);
  }
});

test("desktop brand header stays uppercase and overflow-free at target widths", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop-only BRAND-1 regression");

  for (const width of [1280, 1366, 1440, 1536, 1600, 1648, 1700, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const nav = page.locator(".desktop-nav");
    await expect(nav, `${width}px: desktop navigation must stay visible`).toBeVisible();
    await expect(page.locator("#mobile-menu"), `${width}px: mobile menu must stay out of desktop layout`).toBeHidden();

    const metrics = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>(".site-header")!;
      const nav = document.querySelector<HTMLElement>(".desktop-nav")!;
      const first = nav.querySelector<HTMLElement>("a")!;
      const navBox = nav.getBoundingClientRect();
      const headerBox = header.getBoundingClientRect();
      return {
        overflow: header.scrollWidth - header.clientWidth,
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        textTransform: getComputedStyle(first).textTransform,
        letterSpacing: Number.parseFloat(getComputedStyle(first).letterSpacing),
        fontSize: Number.parseFloat(getComputedStyle(first).fontSize),
        navInsideHeader: navBox.left >= headerBox.left - 1 && navBox.right <= headerBox.right + 1,
      };
    });

    expect(metrics.overflow, `${width}px: header overflow`).toBeLessThanOrEqual(1);
    expect(metrics.documentOverflow, `${width}px: document overflow`).toBeLessThanOrEqual(1);
    expect(metrics.textTransform, `${width}px: main navigation is not uppercase`).toBe("uppercase");
    expect(metrics.letterSpacing, `${width}px: navigation tracking is excessive`).toBeLessThanOrEqual(1.2);
    expect(metrics.fontSize, `${width}px: navigation text became unreadably small`).toBeGreaterThanOrEqual(10.5);
    expect(metrics.navInsideHeader, `${width}px: navigation escapes the header`).toBe(true);
  }
});

test("desktop dropdown supports hover and keyboard focus without submenu accent line", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop-only interaction");
  const group = page.locator('.nav-group:has(> a[href="/steniatka"])');
  const toggle = group.getByRole("button");
  const submenuLink = group.locator(".nav-submenu a").first();

  await group.hover();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(submenuLink).toBeVisible();
  expect(await submenuLink.evaluate((element) => getComputedStyle(element, "::after").content)).toBe("none");

  await page.locator("main").hover();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await toggle.focus();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(submenuLink).toBeVisible();
  await submenuLink.focus();
  await expect(submenuLink).toBeFocused();
  expect(await submenuLink.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe("none");

  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

test("mobile menu scrolls to the final items with Šteniatka expanded", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile-only scroll regression");

  await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
  const menu = page.locator("#mobile-menu");
  const nav = menu.locator(":scope > nav");
  const puppyToggle = nav.locator('[aria-controls="mobile-submenu-steniatka"]');
  const puppySubmenu = nav.locator("#mobile-submenu-steniatka");

  const chevron = puppyToggle.locator("svg");
  const closedTransform = await chevron.evaluate((element) => getComputedStyle(element).transform);
  await puppyToggle.click();
  await expect(puppyToggle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => chevron.evaluate((element) => getComputedStyle(element).transform)).not.toBe(closedTransform);

  const transitionMs = await puppySubmenu.evaluate((element) => {
    const style = getComputedStyle(element);
    const toMilliseconds = (value: string) => value.trim().endsWith("ms")
      ? Number.parseFloat(value)
      : Number.parseFloat(value) * 1000;
    const durations = style.transitionDuration.split(",").map(toMilliseconds);
    const delays = style.transitionDelay.split(",").map(toMilliseconds);
    return Math.max(0, ...durations.map((duration, index) => duration + (delays[index] ?? delays[0] ?? 0)));
  });
  await page.waitForTimeout(transitionMs + 50);

  const metrics = await nav.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      overflowY: style.overflowY,
    };
  });

  expect(metrics.overflowY).toBe("auto");
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  expect(await menu.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  await expect.poll(async () => nav.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return element.scrollTop + element.clientHeight >= element.scrollHeight - 1;
  })).toBe(true);
  await expect(menu.getByRole("link", { name: "Kontakt", exact: true })).toBeInViewport();
});

test("shared editorial hubs and topics keep accessible navigation without overlaying articles", async ({ page, isMobile }) => {
  for (const route of uxFoundationRoutes) {
    await page.goto(route.path);
    await expect(page.locator("main#obsah")).toBeVisible();
    await expectNoHorizontalOverflow(page, route.path);
    const hero = page.locator("[data-section-public-header]").first();
    await expect(hero).toBeVisible();
    await expect(hero.locator(".page-breadcrumbs")).toBeVisible();

    if (route.navigation === "landing") {
      const groups = page.locator("[data-section-article-group]");
      expect(await groups.count(), route.path + ": grouped topics missing").toBeGreaterThan(0);
      await expect(page.locator(".portal-section-tabs")).toHaveCount(0);
      const links = groups.first().getByRole("link");
      await expect(links.first()).toBeVisible();
      if (isMobile) await expectNoHorizontalOverflow(page, route.path + " mobile");
    } else {
      const navigation = page.getByRole("navigation", { name: /Navigácia v sekcii/ });
      await expect(navigation).toBeVisible();
      const content = page.locator("[data-section-public-topic-body]");
      await expect(content).toBeVisible();
      if (isMobile) {
        const picker = navigation.getByRole("combobox");
        await expect(picker).toBeVisible();
        expect(await picker.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
        expect(await navigation.evaluate((element) => getComputedStyle(element).position)).not.toBe("sticky");
      } else {
        await expect(navigation.getByRole("link").first()).toBeVisible();
      }
    }
  }
});

test("structured parent and child pages share the compact section header system", async ({ page }) => {
  for (const pair of compactHeaderPairs) {
    for (const path of pair) {
      await page.goto(path);
      const headerContainer = page.locator("[data-section-public-header]").first();
      await expect(headerContainer, `${path}: compact public header missing`).toBeVisible();
      await expect(headerContainer.locator(".page-breadcrumbs"), `${path}: breadcrumbs missing from compact header`).toBeVisible();
      await expect(headerContainer.locator("h1"), `${path}: compact header title missing`).toBeVisible();
      await expect(page.locator(".portal-section-hero"), `${path}: legacy portal hero must stay removed`).toHaveCount(0);
      await expect(page.locator(".section-hero-photo"), `${path}: category/detail must not render a legacy photo hero`).toHaveCount(0);
      await expectNoHorizontalOverflow(page, path);
    }
  }
});

test("mobile hamburger and menu align to the public gutter with safe targets", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile-only UX-1A regression");
  await page.goto("/starostlivost");
  await expect(page.getByText(/Psie meniny:/)).toHaveCount(0);

  const menuTrigger = page.locator('button[aria-controls="mobile-menu"]:visible');
  await expect(menuTrigger).toHaveAttribute("aria-label", "Otvoriť menu");
  const triggerBox = await measuredBox(menuTrigger, "menu trigger");
  expect(triggerBox.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(triggerBox.x - 16), "hamburger left gutter").toBeLessThanOrEqual(1);

  await menuTrigger.focus();
  await expect(menuTrigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
  const mobileNav = page.locator("#mobile-menu > nav");
  await expect(mobileNav).toBeVisible();
  const navBox = await measuredBox(mobileNav, "mobile menu shell");
  expect(Math.abs(navBox.x - 16), "mobile menu left gutter").toBeLessThanOrEqual(1);
  expect(Math.abs(390 - (navBox.x + navBox.width) - 16), "mobile menu right gutter").toBeLessThanOrEqual(1);

  const visibleTargets = mobileNav.locator("a:visible, button:visible");
  for (let index = 0; index < await visibleTargets.count(); index += 1) {
    const targetBox = await visibleTargets.nth(index).boundingBox();
    if (targetBox) expect(targetBox.height, `mobile menu target ${index}`).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalOverflow(page, "/starostlivost mobile menu");

  await page.keyboard.press("Tab");
  await expect(mobileNav.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menuTrigger).toBeFocused();
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
});

test("representative PortalHub and PortalTopic pages stay Axe-clean", async ({ page }) => {
  for (const route of uxFoundationRoutes) {
    await page.goto(route.path);
    await expectAxeClean(page, route.path);
  }
});

test("puppy equipment stores progress, filters missing items and resets only after confirmation", async ({ page }) => {
  await page.goto("/steniatka/vybava");
  const checklist = page.locator("[data-puppy-equipment]");
  await expect(checklist).toBeVisible();
  const bed = checklist.getByRole("checkbox", { name: /Pelech alebo podložka/ });
  await expect(bed).toBeEnabled();
  await bed.check();
  await expect(checklist.getByRole("status").first()).toContainText("1 z 21");
  await page.reload();
  await expect(bed).toBeChecked();
  await checklist.getByRole("checkbox", { name: "Len nepripravené" }).check();
  await expect(bed).toHaveCount(0);
  await checklist.getByRole("button", { name: "Vynulovať zoznam" }).click();
  await checklist.getByRole("button", { name: "Zrušiť" }).click();
  await expect(checklist.getByRole("status").first()).toContainText("1 z 21");
  await checklist.getByRole("button", { name: "Vynulovať zoznam" }).click();
  await checklist.getByRole("button", { name: "Áno, vynulovať" }).click();
  await expect(bed).not.toBeChecked();
  await expect(checklist.getByRole("status").first()).toContainText("0 z 21");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page, "Výbava pre šteniatko " + width);
  }
});

test("dog health calendar stores separate dog profiles, completed weights and planned appointments", async ({page})=>{
  await page.goto("/starostlivost/zdravotny-kalendar");
  const tool=page.locator("[data-dog-health-calendar]");
  await expect(tool).toBeVisible();
  const name=tool.getByLabel("Meno psa",{exact:true});
  await expect(name).toBeEnabled();
  await name.fill("Neo");await tool.getByRole("button",{name:"Pridať psa",exact:true}).click();
  await name.fill("Luna");await tool.getByRole("button",{name:"Pridať psa",exact:true}).click();
  await tool.getByRole("button",{name:"Pridať záznam",exact:true}).click();
  const editor=tool.getByRole("region",{name:"Úprava zdravotného záznamu"});
  await editor.getByLabel("Druh záznamu").selectOption("weight");
  await editor.getByLabel("Hmotnosť (kg)").fill("12,5");
  await editor.getByRole("button",{name:"Uložiť záznam",exact:true}).click();
  await expect(editor).toHaveCount(0);
  await expect(tool.getByText(/12,5 kg/).first()).toBeVisible();
  await tool.getByRole("button",{name:"Pridať záznam",exact:true}).click();
  await editor.getByLabel("Druh záznamu").selectOption("vet");
  await editor.getByLabel("Názov (nepovinný)").fill("Kontrola Luna");
  await editor.getByRole("button",{name:"Uložiť záznam",exact:true}).click();
  await page.reload();
  await expect(tool.getByText("Kontrola Luna",{exact:true}).first()).toBeVisible();
  const filter=tool.getByLabel("Zobraziť psa");
  const neo=await filter.locator("option").filter({hasText:"Neo"}).getAttribute("value");
  await filter.selectOption(neo!);
  await expect(tool.getByText("Kontrola Luna",{exact:true})).toHaveCount(0);
  await filter.selectOption("all");
  await expect(tool.getByText("Kontrola Luna",{exact:true}).first()).toBeVisible();
  await expect(tool.getByRole("button",{name:"Export budúcich termínov (.ics)"})).toBeEnabled();
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    await expectNoHorizontalOverflow(page,"Zdravotný kalendár "+width);
  }
});

test("health calendar shows the newest same-day weight after reloading legacy records", async ({page})=>{
  await page.evaluate(() => localStorage.setItem("psipedia-dog-health-v1", JSON.stringify({
    dogs:[{id:"neo",name:"Neo"}], entries:[
      {id:"z-first",dogId:"neo",type:"weight",date:"2026-11-27",weight:30,done:true,title:"",notes:""},
      {id:"a-second",dogId:"neo",type:"weight",date:"2026-11-27",weight:31,done:true,title:"",notes:""},
      {id:"older-later-save",dogId:"neo",type:"weight",date:"2026-11-26",weight:29,done:true,title:"",notes:""}
    ]
  })));
  await page.goto("/starostlivost/zdravotny-kalendar");
  const summary=page.getByRole("heading",{name:"História a hmotnosť",exact:true}).locator("..");
  await expect(summary.getByText(/31 kg/)).toBeVisible();
  await expect(summary.getByText(/30 kg/)).toHaveCount(0);
  await page.reload();
  await expect(summary.getByText(/31 kg/)).toBeVisible();
});

test("dog calculators recalculate, reject invalid inputs and fit small screens",async({page})=>{
  await page.goto("/starostlivost/kalkulacky");
  const tool=page.locator("[data-dog-calculators]");
  await expect(tool).toBeVisible();
  const cost=tool.locator("#spotreba");
  await cost.getByLabel("Veľkosť balenia (kg)").fill("12");
  await cost.getByLabel("Cena balenia (€)").fill("60");
  await cost.getByLabel("Denná dávka (g)").fill("300");
  await expect(cost.getByRole("status")).toContainText("40,0 dní");
  await cost.getByLabel("Denná dávka (g)").fill("0");
  await expect(cost.getByRole("status")).toHaveText("Zadaj dennú dávku od 0,1 do 10 000 g.");
  await cost.getByLabel("Denná dávka (g)").fill("300");
  await cost.getByLabel("Veľkosť balenia (kg)").fill("0");
  await expect(cost.getByRole("status")).toHaveText("Zadaj veľkosť balenia od 0,01 do 1 000 kg.");
  await cost.getByLabel("Veľkosť balenia (kg)").fill("12");
  await cost.getByLabel("Cena balenia (€)").fill("-1");
  await expect(cost.getByRole("status")).toHaveText("Zadaj cenu balenia od 0 do 100 000 €.");
  await cost.getByLabel("Cena balenia (€)").fill("0");
  await expect(cost.getByRole("status")).toContainText("0,00");
  const energy=tool.locator("#energia");
  await energy.getByLabel("Hmotnosť psa (kg)").fill("16");
  await expect(energy.getByRole("status").first()).toContainText("896 kcal/deň");
  await energy.getByLabel("Energetická hodnota krmiva",{exact:true}).fill("4000");
  await expect(energy.getByRole("status").last()).toContainText("224,0 g/deň");
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:900});await expectNoHorizontalOverflow(page,"Psie kalkulačky "+width);}
});

test("event calendar exposes a filtered subscription URL and public ICS response",async({page,request})=>{
  await page.goto("/podujatia");
  const panel=page.locator("[data-event-subscription]");
  await expect(panel).toBeVisible();
  await panel.getByLabel("Kraj odberu",{exact:true}).selectOption("Nitriansky kraj");
  await panel.getByLabel("Typ podujatia v odbere",{exact:true}).selectOption("Výstava");
  const url=new URL(await panel.getByLabel("Adresa odberu").inputValue());
  expect(url.searchParams.get("region")).toBe("Nitriansky kraj");
  expect(url.searchParams.get("typ")).toBe("Výstava");
  const response=await request.get(url.pathname+url.search);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/calendar");
  expect(await response.text()).toContain("BEGIN:VCALENDAR");
  expect((await request.get(url.pathname+"?typ=unknown")).status()).toBe(400);
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:900});await expectNoHorizontalOverflow(page,"Odber podujatí "+width);}
});

test("global search provides short-query feedback, static shortcuts and usable return focus", async ({ page, isMobile }) => {
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie", exact: true });
  const drawer = page.locator("#mobile-menu");
  const suggestionRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/public/search/suggestions") suggestionRequests.push(request.url());
  });
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  if (isMobile) {
    await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
    await expect(drawer).toHaveAttribute("aria-hidden", "false");
    await drawer.getByRole("button", { name: "Hľadať na Psipedii", exact: true }).click();
    await expect(drawer).toHaveAttribute("aria-hidden", "true");
  } else {
    await trigger.click();
  }
  const dialog = page.getByRole("dialog", { name: "Vyhľadávanie" });
  const input = dialog.getByRole("textbox", { name: "Hľadaný výraz" });
  const shortcuts = dialog.getByRole("navigation", { name: "Rýchle odkazy" });
  const submit = dialog.getByRole("button", { name: "Hľadať", exact: true });
  const validation = dialog.getByRole("alert");
  await expect(input).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(shortcuts).toBeVisible();
  for (const [label, href] of [
    ["Plemená", "/plemena"], ["Veterinári", "/adresar/veterinari"],
    ["Podujatia", "/podujatia"], ["Pomoc psom", "/pomoc-psom"],
  ]) {
    const link = shortcuts.getByRole("link", { name: label, exact: true });
    await expect(link).toHaveAttribute("href", href);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(dialog.locator("[data-public-live-search]")).toHaveCount(0);
  const lastShortcut = shortcuts.getByRole("link", { name: "Pomoc psom", exact: true });
  await lastShortcut.focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Zavrieť vyhľadávanie", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(lastShortcut).toBeFocused();

  for (const query of ["", "a", "  "]) {
    await input.fill(query);
    await submit.click();
    await expect(validation).toHaveText("Zadaj aspoň dva znaky.");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription("Zadaj aspoň dva znaky.");
    await expect(input).toBeFocused();
    await expect(page).toHaveURL("/");
  }
  expect(suggestionRequests).toEqual([]);
  const accessibility = await new AxeBuilder({ page }).include(".search-modal")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations.filter(item => item.impact === "critical" || item.impact === "serious")).toEqual([]);
  await expectNoHorizontalOverflow(page, "global search validation");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(input).toBeFocused();
  await expect(validation).toHaveCount(0);
  await input.fill("Labrador");
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await expect(shortcuts).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Zobraziť všetky výsledky pre „Labrador“" })).toBeVisible();
  await submit.click();
  await expect(page).toHaveURL(url => url.pathname === "/hladat" && url.searchParams.get("q") === "Labrador");
  await expect(dialog).toHaveCount(0);
});

test("global search shortcuts close the dialog and navigate without entering text", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie", exact: true });
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Vyhľadávanie" });
  await dialog.getByRole("navigation", { name: "Rýchle odkazy" }).getByRole("link", { name: "Plemená", exact: true }).click();
  await expect(page).toHaveURL("/plemena");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("main#obsah")).toBeVisible();
});
