import { useNavigate } from "@tanstack/react-router";
import { Swords } from "lucide-react";
import type { AppPlugin } from "../../app/host";
import { useT } from "../../app/i18n";
import { Button } from "../../ui/Button";
import { EncounterPage } from "./EncounterPage";

function ToolbarButton() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Button variant="ghost" size="icon" onClick={() => navigate({ to: "/p/$page", params: { page: "encounter" } })} aria-label={t("encounter.title")} title={t("encounter.title")}>
      <Swords size={19} />
    </Button>
  );
}

/** The DM's combat screen: initiative order and everyone's hit points on one page. */
export const encounterPlugin: AppPlugin = {
  manifest: {
    id: "builtin.encounter",
    version: "1.0.0",
    name: { en: "Party Combat", zh: "全队战斗" },
    description: { en: "Initiative order and hit points for the whole table.", zh: "在一页里管理全桌的先攻顺序和生命值。" },
    engine: "^0.1.0",
    kind: "ui",
    builtin: true,
  },
  contributes: {
    slots: [
      { id: "encounter", slot: "app.page", title: { en: "Party Combat", zh: "全队战斗" }, icon: "swords", component: EncounterPage },
      { id: "encounter.toolbar", slot: "library.action", component: ToolbarButton },
    ],
  },
};
