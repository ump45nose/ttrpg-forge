import { expect, test } from "@playwright/test";
import { hp, startFromSample, takeDamage } from "./helpers";

test("back closes what is open first, then leaves the page", async ({ page }) => {
  await startFromSample(page, "布伦·铁誓");
  const sheetUrl = page.url();
  await page.getByRole("button", { name: /^生命 / }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(page.url()).toBe(sheetUrl);
  // the browser's forward in between must not wear it out
  await page.goForward();
  await page.getByRole("button", { name: /^生命 / }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(page.url()).toBe(sheetUrl);
  await page.goBack();
  expect(page.url()).toBe(sheetUrl);
  // closed by hand: the next back is a real one
  await takeDamage(page, 3);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "你的队伍" })).toBeVisible();
});

test("one character in two windows keeps both windows' changes", async ({ page, context }) => {
  await startFromSample(page, "布伦·铁誓");
  const [full] = await hp(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole("button", { name: /^生命 \d+/ })).toBeVisible();
  await takeDamage(page, 7);
  await expect.poll(async () => (await hp(other))[0]).toBe(full - 7);
  await takeDamage(other, 3);
  await expect.poll(async () => (await hp(page))[0]).toBe(full - 10);
  await page.reload();
  expect((await hp(page))[0]).toBe(full - 10);
});

test("finish it for me: a class is enough, and one undo takes it back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建角色" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "开始" }).click();
  await page.getByRole("button", { name: "法师", exact: true }).click();
  await page.getByRole("button", { name: "选择 法师" }).click();
  await page.getByRole("button", { name: /确认$/ }).click();
  await page.getByRole("button", { name: "帮我补全剩下的" }).click();
  await expect(page.getByText("准备就绪")).toBeVisible();
  await page.getByRole("status").getByRole("button", { name: "撤销" }).click();
  await expect(page.getByText("需要处理")).toBeVisible();
});

test("party combat: order, turns, and hit points shared with the sheet", async ({ page }) => {
  await startFromSample(page, "布伦·铁誓");
  const [full] = await hp(page);
  await page.goBack();
  await page.getByRole("button", { name: "全队战斗" }).click();
  await page.getByRole("button", { name: "加入角色" }).click();
  await page.getByRole("checkbox", { name: "布伦·铁誓" }).click();
  await page.getByRole("button", { name: "完成" }).click();
  await page.getByRole("button", { name: "加入怪物" }).click();
  await page.getByLabel("名字").fill("地精");
  await page.getByLabel("生命值上限").fill("7");
  await page.getByLabel("数量").fill("2");
  await page.getByRole("button", { name: "加入战斗" }).click();

  const setInit = async (who: string, n: number) => {
    await page.getByRole("textbox", { name: `${who}的先攻` }).fill(String(n));
    await page.getByRole("textbox", { name: `${who}的先攻` }).press("Enter");
  };
  await setInit("布伦·铁誓", 10);
  await setInit("地精 1", 18);
  await setInit("地精 2", 5);
  const rows = page.getByRole("list", { name: "先攻顺序" }).getByRole("listitem");
  await expect(rows).toHaveText([/地精 1/, /布伦·铁誓/, /地精 2/]);

  await page.getByRole("button", { name: "开始战斗" }).click();
  await expect(rows.nth(0)).toHaveAttribute("aria-current", "step");

  await page.getByRole("button", { name: "地精 2 生命值 7/7" }).click();
  await page.getByRole("textbox", { name: "数值" }).fill("9");
  await page.getByRole("button", { name: "伤害 9" }).click();
  await expect(rows.nth(2)).toContainText("倒下");

  await page.getByRole("button", { name: `布伦·铁誓 生命值 ${full}/${full}` }).click();
  await page.getByRole("textbox", { name: "数值" }).fill("4");
  await page.getByRole("button", { name: "伤害 4", exact: true }).click();
  await expect(page.getByRole("button", { name: `布伦·铁誓 生命值 ${full - 4}/${full}` })).toBeVisible();

  // the dead goblin is passed over: after the fighter it is round 2
  await page.getByRole("button", { name: "下一位" }).click();
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "下一位" }).click();
  await expect(rows.nth(0)).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("第 2 轮")).toBeVisible();

  // undo takes back its own hit, not what came after it
  const hit = async (n: number) => {
    await page.getByRole("button", { name: /^地精 1 生命值/ }).click();
    await page.getByRole("textbox", { name: "数值" }).fill(String(n));
    await page.getByRole("button", { name: `伤害 ${n}`, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  };
  await hit(2);
  await hit(3);
  await page.getByRole("status").locator("div", { hasText: /^地精 1 · 伤害 2撤销$/ }).getByRole("button").click();
  await expect(page.getByRole("button", { name: "地精 1 生命值 4/7" })).toBeVisible();

  await page.reload();
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "打开布伦·铁誓的角色卡" }).click();
  expect((await hp(page))[0]).toBe(full - 4);
});
