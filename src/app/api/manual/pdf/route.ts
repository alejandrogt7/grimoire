import { NextRequest } from "next/server";
import { PDFDocument, rgb, StandardFonts, PDFFont, PDFPage } from "pdf-lib";
import {
  FORGOTTEN_REALMS_CALENDAR,
  FORGOTTEN_REALMS_CITIES,
  FORGOTTEN_REALMS_DEITIES,
  FORGOTTEN_REALMS_ERA,
  FORGOTTEN_REALMS_FACTIONS,
} from "@/lib/forgottenRealms";
import {
  ABILITY_LABELS,
  BACKGROUNDS,
  CLASSES,
  CONDITIONS,
  RACES,
  SKILLS,
} from "@/lib/srd5e";
import { AbilityKey, ConditionKey, SkillKey } from "@/types/game";

// Sanitize characters outside WinAnsi (StandardFonts) so pdf-lib never throws
function winAnsiSafe(text: string): string {
  return text
    .replace(/[—–]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/·/g, " - ")
    .replace(/×/g, "x")
    .replace(/û/g, "u")
    .replace(/Û/g, "U")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = winAnsiSafe(text);
  const words = safe.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

export async function GET(req: NextRequest) {
  const download = req.nextUrl.searchParams.get("download") === "1";

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle("Grimoire - Manual del Jugador D&D 5e y Atlas de Faerun");
  pdfDoc.setAuthor("Grimoire Solo D&D 5e");
  pdfDoc.setSubject("Manual de reglas 5e, razas, clases, combate tactico y Los Reinos Olvidados");

  const fontSerifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const fontSerif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const PAGE_W = 595.28; // A4
  const PAGE_H = 841.89;
  const MARGIN_X = 48;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const TOP_Y = PAGE_H - 58;
  const BOTTOM_Y = 54;

  const gold = rgb(0.72, 0.52, 0.18);
  const darkInk = rgb(0.13, 0.11, 0.14);
  const mutedInk = rgb(0.36, 0.34, 0.38);
  const crimson = rgb(0.55, 0.12, 0.16);
  const parchmentBg = rgb(0.985, 0.975, 0.95);
  const ruleGray = rgb(0.84, 0.8, 0.72);

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = TOP_Y;

  const newPage = (isCover = false) => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    // Warm subtle parchment page background
    page.drawRectangle({
      x: 0,
      y: 0,
      width: PAGE_W,
      height: PAGE_H,
      color: parchmentBg,
    });
    // Thin decorative brass border
    page.drawRectangle({
      x: 24,
      y: 24,
      width: PAGE_W - 48,
      height: PAGE_H - 48,
      borderColor: gold,
      borderWidth: isCover ? 2 : 0.75,
    });
    y = TOP_Y;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM_Y) {
      newPage();
    }
  };

  const drawSectionHeading = (num: string, title: string) => {
    ensureSpace(46);
    y -= 10;
    page.drawText(winAnsiSafe(`${num}. ${title.toUpperCase()}`), {
      x: MARGIN_X,
      y,
      size: 15,
      font: fontSerifBold,
      color: crimson,
    });
    y -= 6;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 1.2,
      color: gold,
    });
    y -= 16;
  };

  const drawSubheading = (title: string) => {
    ensureSpace(26);
    y -= 4;
    page.drawText(winAnsiSafe(title), {
      x: MARGIN_X,
      y,
      size: 11.5,
      font: fontSansBold,
      color: darkInk,
    });
    y -= 14;
  };

  const drawParagraph = (text: string, fontSize = 9.5, indent = 0, color = darkInk) => {
    const lines = wrapText(text, fontSans, fontSize, CONTENT_W - indent);
    const lineH = fontSize + 4;
    for (const line of lines) {
      ensureSpace(lineH + 2);
      page.drawText(line, {
        x: MARGIN_X + indent,
        y,
        size: fontSize,
        font: fontSans,
        color,
      });
      y -= lineH;
    }
    y -= 3;
  };

  const drawBullet = (label: string, body: string) => {
    const full = `- ${label}: ${body}`;
    const lines = wrapText(full, fontSans, 9.2, CONTENT_W - 8);
    const lineH = 13;
    ensureSpace(Math.min(lines.length, 3) * lineH + 4);
    lines.forEach((line, idx) => {
      ensureSpace(lineH + 2);
      page.drawText(line, {
        x: MARGIN_X + (idx === 0 ? 4 : 12),
        y,
        size: 9.2,
        font: idx === 0 && line.length < 75 && !body ? fontSansBold : fontSans,
        color: darkInk,
      });
      y -= lineH;
    });
    y -= 2;
  };

  // ─── COVER PAGE ──────────────────────────────────────────────────────────────
  newPage(true);
  page.drawRectangle({
    x: 24,
    y: PAGE_H - 220,
    width: PAGE_W - 48,
    height: 196,
    color: rgb(0.11, 0.09, 0.13),
  });
  page.drawText("GRIMOIRE", {
    x: MARGIN_X,
    y: PAGE_H - 108,
    size: 40,
    font: fontSerifBold,
    color: rgb(0.95, 0.83, 0.55),
  });
  page.drawText(winAnsiSafe("MANUAL DEL JUGADOR D&D 5e Y ATLAS DE LOS REINOS OLVIDADOS"), {
    x: MARGIN_X,
    y: PAGE_H - 142,
    size: 13,
    font: fontSansBold,
    color: rgb(0.92, 0.88, 0.8),
  });
  page.drawText(
    winAnsiSafe("Guia completa de reglas, razas, clases, combate tactico 2D, relaciones y canon de Faerun"),
    {
      x: MARGIN_X,
      y: PAGE_H - 166,
      size: 10,
      font: fontSerif,
      color: rgb(0.75, 0.72, 0.66),
    }
  );

  y = PAGE_H - 260;
  drawSubheading("INDICE DE CONTENIDOS");
  const toc = [
    "1. Fundamentos del Sistema d20, Ventaja y Tiradas Fisicas",
    `2. Razas Jugables de D&D 5e (${RACES.length} razas completas)`,
    `3. Clases y Vocaciones (${CLASSES.length} clases con dado de golpe, conjuros y equipo)`,
    "4. Atributos, 18 Habilidades y Trasfondos",
    "5. Combate Tactico en Tablero 2D (Reglas 5e, Cobertura, Conjuros AoE y Muerte)",
    "6. Estados y Condiciones (15 estados oficiales)",
    "7. Mundo Vivo, Bolsillos Objetivos y Sistema de Relaciones (Amor, Lealtad, Respeto, Miedo)",
    "8. Atlas Oficial de Los Reinos Olvidados (Faerun - Ciudades, Facciones, Dioses y Calendario)",
  ];
  for (const item of toc) {
    drawParagraph(item, 10.5, 8, darkInk);
  }

  y -= 16;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: PAGE_W - MARGIN_X, y },
    thickness: 0.8,
    color: ruleGray,
  });
  y -= 20;
  drawParagraph(
    "En Grimoire las reglas mandan y la IA narra: el motor determinista aplica los resultados reales de tus dados fisicos 3D, la economia de accion 5e, el alcance de armas, la cobertura, los bolsillos reales de cada PNJ y la evolucion de las ciudades.",
    10,
    0,
    mutedInk
  );

  // ─── SECTION 1: CORE D20 RULES ───────────────────────────────────────────────
  newPage();
  drawSectionHeading("1", "Fundamentos del Sistema d20 y Dados Fisicos");
  drawParagraph(
    "Toda accion incierta se resuelve cogiendo y lanzando fisicamente los dados 3D sobre el tapete: suma el resultado de 1d20 + tu modificador de atributo + tu bonificador de competencia (si eres competente) y comparalo contra la Clase de Dificultad (CD) o la Clase de Armadura (CA) del objetivo."
  );
  drawBullet("Modificador de Atributo", "Se calcula como floor((Puntuacion - 10) / 2). Ej: 10-11 = +0, 14-15 = +2, 16-17 = +3, 18-19 = +4.");
  drawBullet("Bonificador de Competencia", "Empieza en +2 (Nv.1-4), sube a +3 (Nv.5-8), +4 (Nv.9-12), +5 (Nv.13-16) y +6 (Nv.17-20).");
  drawBullet("Ventaja y Desventaja", "Con Ventaja lanzas 2d20 y te quedas el mayor; con Desventaja lanzas 2d20 y te quedas el menor. Si coinciden ambas, se cancelan mutuamente.");
  drawBullet("Critico (20 Natural) y Pifia (1 Natural)", "En tiradas de ataque, un 20 natural siempre impacta y duplica los dados de dano del arma. Un 1 natural siempre falla.");
  drawBullet("Descanso Corto (1 hora)", "Gastas Dados de Golpe para recuperar PG y recargas habilidades cortas (y espacios de conjuro del Brujo).");
  drawBullet("Descanso Largo (8 horas)", "Recuperas el 100% de tus PG maximos, todos tus Espacios de Conjuro y la mitad de tus Dados de Golpe.");

  // ─── SECTION 2: ALL PLAYABLE RACES ───────────────────────────────────────────
  drawSectionHeading("2", `Razas Jugables (${RACES.length} Razas de D&D 5e)`);
  for (const r of RACES) {
    const bonuses = Object.entries(r.bonuses)
      .map(([k, v]) => `+${v} ${ABILITY_LABELS[k as AbilityKey]?.short || k}`)
      .join(", ");
    const feats = r.features.map((f) => `${f.name}: ${f.description}`).join(" | ");
    drawBullet(
      `${r.name} (Vel. ${r.speed} pies | ${bonuses})`,
      `${r.description} Rasgos: ${feats}`
    );
  }

  // ─── SECTION 3: ALL PLAYABLE CLASSES ─────────────────────────────────────────
  drawSectionHeading("3", `Clases y Vocaciones (${CLASSES.length} Clases 5e)`);
  for (const c of CLASSES) {
    const saves = c.savingThrows.map((s) => ABILITY_LABELS[s].short).join(" y ");
    const feats = c.features.map((f) => `${f.name} (${f.description})`).join("; ");
    const spells = c.startingSpells.length
      ? ` Conjuros iniciales: ${c.startingSpells.map((s) => s.name).join(", ")}.`
      : "";
    drawBullet(
      `${c.name} (Dado de Golpe d${c.hitDie} | Salvaciones: ${saves})`,
      `${c.description} ${feats}.${spells}`
    );
  }

  // ─── SECTION 4: SKILLS & BACKGROUNDS ─────────────────────────────────────────
  drawSectionHeading("4", "Las 18 Habilidades y Trasfondos");
  drawSubheading("Habilidades 5e");
  for (const sk of Object.keys(SKILLS) as SkillKey[]) {
    const s = SKILLS[sk];
    drawBullet(`${s.name} (${ABILITY_LABELS[s.ability].short})`, s.hint);
  }
  drawSubheading("Trasfondos");
  for (const bg of BACKGROUNDS) {
    drawBullet(`${bg.name} (${bg.gold} po iniciales)`, `${bg.description} Competencias: ${bg.skills.map((k) => SKILLS[k].name).join(", ")}.`);
  }

  // ─── SECTION 5: TACTICAL 2D COMBAT ───────────────────────────────────────────
  drawSectionHeading("5", "Combate Tactico en Tablero 2D (Estilo Baldur's Gate 3)");
  drawParagraph(
    "Cada casilla del tablero representa 5 pies (1,5 metros). En tu turno dispones de una Economia de Accion estricta controlada por codigo:"
  );
  drawBullet("1 Accion Principal (ACC)", "Atacar con arma, lanzar un conjuro, Empujar (Atletismo para desplazar 5 pies o derribar), Esquivar, Destrabarse, Correr u Ocultarse.");
  drawBullet("1 Accion Adicional (BON)", "Beber pocion rapida, Furia (Barbaro), Tomar Aliento (Guerrero), Accion Astuta (Picaro) o conjuros bonus.");
  drawBullet("Movimiento en pies", "Normalmente 30 pies (6 casillas). Haz clic en cualquier casilla azul; las casillas rojas avisan de Ataques de Oportunidad.");
  drawBullet("1 Reaccion (REAC)", "Ataques de Oportunidad al abandonar un enemigo tu alcance cuerpo a cuerpo, o conjuros de reaccion.");
  drawBullet("Cobertura Real por Linea de Vision", "Mesas, barriles y rocas otorgan Cobertura Media (+2 CA). Columnas, muros y arboles otorgan Cobertura Tres Cuartos (+5 CA).");
  drawBullet("Conjuros con Plantillas AoE", "Selecciona un conjuro en el dock para proyectar su Esfera, Cono o Linea sobre el tablero. Conjuros de fuego o grasa pintan superficies tacticas reales en el suelo.");
  drawBullet("Salvaciones contra Muerte (0 PG)", "Al caer a 0 PG lanzas 1d20 cada turno (CD 10). 20 natural te devuelve 1 PG al instante; 1 natural cuenta 2 fallos; 3 fallos significan la muerte. En modo solitario, 3 exitos te devuelven la consciencia con 1 PG (Derribado) para evitar bloqueos.");

  // ─── SECTION 6: CONDITIONS ───────────────────────────────────────────────────
  drawSectionHeading("6", "Estados y Condiciones (15 Estados)");
  for (const ck of Object.keys(CONDITIONS) as ConditionKey[]) {
    drawBullet(CONDITIONS[ck].name, CONDITIONS[ck].hint);
  }

  // ─── SECTION 7: RELATIONSHIPS & OBJECTIVE WORLD ──────────────────────────────
  drawSectionHeading("7", "Relaciones con PNJs, Economia y Mundo Objetivo");
  drawParagraph(
    "Cada PNJ tiene su propia ficha, personalidad, apariencia, gustos, disgustos, recuerdos individuales y bolsillos predefinidos. Sus sentimientos hacia ti evolucionan en 4 ejes visibles en tu Wiki:"
  );
  drawBullet("Amor / Afecto (0 a 100 - Corazones)", "Mide el carino, simpatia, atraccion o devocion romantica. Crece respetando sus gustos, protegiendolo y compartiendo momentos.");
  drawBullet("Lealtad / Confianza (-100 a +100 - Escudos)", "Determina si te ayuda gratis, comparte secretos o acepta unirse como companero.");
  drawBullet("Respeto (-100 a +100 - Coronas)", "Crece con hazanas, honor, autoridad y victorias.");
  drawBullet("Miedo (0 a 100 - Calaveras)", "Crece al intimidar o mostrar crueldad; facilita sobornos y rendiciones, pero puede generar traicion.");
  drawBullet("Bolsillos y Tiendas Fijas", "Cada enemigo lleva un inventario objetivo (muchos no llevan nada de valor) y cada ciudad tiene su gobernador, economia y mercado fijo.");
  drawBullet("Cronica Infinita", "Cuando completes el arco principal, pulsa 'Siguiente Cronica' en el Compendio para archivar tu legado y forjar el Arco II conservando tu personaje, nivel, equipo y companeros.");

  // ─── SECTION 8: FORGOTTEN REALMS ATLAS ───────────────────────────────────────
  newPage();
  drawSectionHeading("8", "Atlas Oficial de Los Reinos Olvidados (Faerun)");
  drawParagraph(`Era actual: ${FORGOTTEN_REALMS_ERA}`);
  drawParagraph(
    `Calendario de Harptos (12 meses de 30 dias + 5 dias festivos): ${FORGOTTEN_REALMS_CALENDAR.join(", ")}. Moneda: 10 pc = 1 pp; 10 pp = 1 po; 10 po = 1 ppt.`
  );

  drawSubheading("Ciudades Principales de la Costa de la Espada y Faerun");
  for (const city of FORGOTTEN_REALMS_CITIES) {
    drawBullet(
      `${city.name} (${city.region} | ${city.populationSize})`,
      `Gobernador: ${city.governor}. Economia: ${city.economy} ${city.description}`
    );
  }

  drawSubheading("Facciones Canonicas");
  for (const f of FORGOTTEN_REALMS_FACTIONS) {
    drawBullet(`${f.name} (${f.alignment})`, `${f.goal} Sede: ${f.headquarters}.`);
  }

  drawSubheading("Panteon de Faerun (Deidades Principales)");
  for (const d of FORGOTTEN_REALMS_DEITIES) {
    drawBullet(`${d.name}, ${d.title} (${d.alignment})`, `Dominios: ${d.domains}. Esfera: ${d.portfolio}.`);
  }

  // Stamp page numbers on every page (skip cover)
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    if (idx === 0) return;
    const footer = `Grimoire - Manual del Jugador D&D 5e    |    Pagina ${idx + 1} de ${totalPages}`;
    p.drawText(footer, {
      x: MARGIN_X,
      y: 34,
      size: 8,
      font: fontSans,
      color: mutedInk,
    });
  });

  const pdfBytes = await pdfDoc.save();
  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="Manual-del-Jugador-Grimoire-5e.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
