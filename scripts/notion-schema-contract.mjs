/** Snapshot of the active Psipedia↔Notion field contracts (updated 23 Nov 2026).
 * Tracks integration and safety columns, not unrelated optional view columns.
 * Review changes in Git; this manifest never mutates Notion or D1.
 */
export const NOTION_SCHEMA_CONTRACTS = [
  {
    "name": "Články",
    "id": "ae042534-c878-427e-bc76-ef587a8c61cf",
    "properties": {
      "Názov": "title",
      "Kategória": "select",
      "Podsekcia": "select",
      "Typ obsahu": "select",
      "Stav": "select",
      "Sync stav": "select",
      "Odoslať na Psipedia": "checkbox",
      "Slug": "rich_text",
      "SEO title": "rich_text",
      "Meta description": "rich_text",
      "Hlavné kľúčové slovo": "rich_text",
      "Psipedia ID": "rich_text",
      "Sync chyba": "rich_text",
      "Alt text obrázka": "rich_text",
      "Hlavný obrázok URL": "url",
      "Zdroj obrázka": "url",
      "URL Psipedia": "url",
      "Dátum publikácie": "date",
      "Posledný sync": "date"
    },
    "options": {
      "Stav": [
        "Ready",
        "Publikované"
      ]
    }
  },
  {
    "name": "Facebook obrázky",
    "id": "2d945afe-0c79-467e-b9e6-6b0f62a27a49",
    "properties": {
      "Názov": "title",
      "Stav": "status",
      "Text na Facebook": "rich_text",
      "Poznámka": "rich_text",
      "Chyba publikovania": "rich_text",
      "Facebook Post ID": "rich_text",
      "Obrázok": "files",
      "Povoliť publikovanie": "checkbox",
      "Súhlas majiteľa – priame publikovanie": "checkbox",
      "Dátum a čas publikovania": "date",
      "Publikované o": "date",
      "Facebook URL": "url"
    }
  },
  {
    "name": "Katalóg služieb V3",
    "id": "8785fd64-36c3-4acf-aade-ad99c30ad45d",
    "properties": {
      "Názov": "title",
      "Option ID": "rich_text",
      "Skupina": "rich_text",
      "Význam": "rich_text",
      "Verzia": "number",
      "Typ": "select",
      "Hlavná kategória": "select",
      "Druh hodnoty": "select",
      "Kategórie": "multi_select"
    }
  }
];
