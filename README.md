# Lisovna

Desktopová aplikace (macOS + Windows) pro přehled zakázek v lisovně LP desek.
Data žijí v **Google tabulce** – aplikace je čte a zapisuje, takže můžeš zakázky upravovat v aplikaci i přímo v tabulce a kdokoli s aplikací (nebo tabulkou) kdekoli vidí totéž.

```
Google tabulka  ⇄  Apps Script (malé API v tabulce)  ⇄  aplikace Lisovna (Mac / Windows, víc počítačů najednou)
```

## Co aplikace umí

- **Barvy podle stavu**: Čeká (výchozí), **V lisu – žlutá**, Kompletace – fialová, **Hotovo – zelená**, Odesláno – tlumeně zelená, **Problém – červená**. Zakázka po termínu odeslání (a nehotová) se navíc zvýrazní červeně se štítkem „po termínu“.
- **Sloupce v pořadí toku výroby**: Stav → Titul → Zákazník → Ks (+ progres vylisováno) → Barva/kód → Pytlík → Kompletace → Expedice → Přijato → Odeslat do (s odpočtem „za 3 dny“) → Poznámka.
- **Řazení** podle termínu, přijetí, názvu, zákazníka, ks, stavu, barvy nebo poslední úpravy (i kliknutím na hlavičku sloupce).
- **Seskupení** podle stavu, zákazníka, týdne odeslání, barvy nebo expedice (se součty ks).
- **Dva pohledy**: tabulka a nástěnka podle stavů (přetažením karty změníš stav).
- **Přehledové dlaždice**: rozpracováno (kolik ks zbývá vylisovat), v lisu, odeslat do 7 dní, hotovo k expedici, po termínu – kliknutím filtrují.
- Rychlá změna stavu kliknutím na štítek, hledání, napovídání hodnot (zákazníci, barvy, pytlíky…), export CSV, tisk/PDF aktuálního pohledu, skrývání sloupců, světlý/tmavý režim.
- Automatická synchronizace (výchozí každých 30 s), offline zobrazí poslední stažená data.
- Bez nastavení běží v **demo režimu** s ukázkovými daty.

Klávesy: `⌘/Ctrl+N` nová zakázka · `⌘/Ctrl+F` hledat · `⌘/Ctrl+R` synchronizovat · `⌘/Ctrl+Enter` uložit · `Esc` zavřít.

---

## 1) Napojení na Google tabulku (jednou, cca 5 minut)

1. Otevři svou tabulku se zakázkami → **Rozšíření → Apps Script**.
2. Smaž obsah `Code.gs` a vlož tam celý soubor [`apps-script/Code.gs`](apps-script/Code.gs).
3. Nahoře ve skriptu změň `TOKEN = 'ZMEN-TOTO-HESLO'` na vlastní heslo. Pokud zakázky nejsou na prvním listu, vyplň `SHEET_NAME`.
4. Ulož (💾). V rozbalovátku funkcí vyber **`setupSheet`** a klikni **Spustit** → povol oprávnění (Google ukáže varování „neověřená aplikace“ → Rozšířené → Přejít na…, je to tvůj vlastní skript).
   - Doplní chybějící sloupce (ID, Stav, Vylisováno, Kód barvy, … , Upraveno), přidá roletku stavů a **obarví řádky i v Google tabulce**.
5. **Nasadit → Nové nasazení** → typ **Webová aplikace**
   - Spustit jako: **Já**
   - Kdo má přístup: **Kdokoli**
   - Nasadit → zkopíruj **URL webové aplikace** (končí `/exec`).
6. V aplikaci Lisovna → ⚙️ **Nastavení** → vlož URL a heslo → **Otestovat spojení** → Uložit.

**Tvoje existující sloupce** se poznají podle názvu (bez ohledu na diakritiku a velká písmena), např. „Název“, „Počet ks“, „Od koho“, „Datum objednávky“, „Termín“, „Pytlík“… Pokud se tvůj sloupec jmenuje jinak, přidej jeho název do `aliases` v `FIELDS` na začátku skriptu.

> Po každé úpravě `Code.gs` je potřeba **Nasadit → Spravovat nasazení → ✏️ → Verze: Nová verze → Nasadit** (URL zůstane stejná).

Řádky zapsané ručně v tabulce dostanou automaticky ID a čas „Upraveno“. Stav pište jako: `Čeká`, `V lisu`, `Kompletace`, `Hotovo`, `Odesláno`, `Problém` (aplikace pozná i „lisuje se“, „expedováno“, „chyba“ apod.).

## 2) Build přes GitHub Actions

1. Nahraj složku do nového GitHub repozitáře (větev `main`).
2. Build se spustí sám (nebo Actions → *Build Lisovna* → *Run workflow*).
3. Hotové soubory stáhneš v Actions → poslední běh → **Artifacts**:
   - `Lisovna-macOS` → `Lisovna-mac.dmg` (Intel i Apple Silicon)
   - `Lisovna-Windows` → instalátor `Lisovna-Setup-x.y.z.exe` a `Lisovna-Portable-x.y.z.exe` (bez instalace)
4. Tag `v1.0.0` (`git tag v1.0.0 && git push --tags`) vytvoří i GitHub Release se soubory.

**První spuštění (aplikace není podepsaná certifikátem):**
- **macOS**: přetáhni Lisovna do Aplikací → pravým tlačítkem **Otevřít** → Otevřít. Pokud hlásí „poškozená“: v Terminálu `xattr -cr /Applications/Lisovna.app`.
- **Windows**: SmartScreen → **Další informace → Přesto spustit**.

## Lokální spuštění (volitelné)

```bash
npm install
npm start
```

## Struktura

```
main.js            Electron – okno, nastavení, HTTP volání na Apps Script
preload.js         bezpečný most renderer ↔ main
renderer/          UI (index.html, styles.css, app.js) – čisté HTML/CSS/JS
apps-script/Code.gs  API v Google tabulce
build/icon.png     ikona
.github/workflows/build.yml
```

## Poznámky

- Při úpravě se posílají jen změněná pole, takže dva lidé upravující různé věci téže zakázky si nepřepíšou práci. Při úpravě stejného pole vyhrává poslední uložení.
- Heslo (TOKEN) chrání API – kdo má URL bez hesla, data neuvidí.
- Nastavení aplikace je uložené lokálně v uživatelské složce (každý počítač zvlášť).
