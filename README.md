# Grimoire — Open-Source Solo D&D 5e Campaign Simulator

> **El simulador de campañas de D&D 5e en solitario con IA más ambicioso, local-first y de código abierto.**  
> Estética *Brass & Gold + Liquid Glass*, tablero táctico 3D interactivo, dados poliédricos 3D con físicas, memoria a largo plazo y libertad total de roleo sin censura forzada ni *plot armor*.

---

## Visión del Proyecto (Qué queremos construir)

**Grimoire** nace con un objetivo claro: ser la alternativa definitiva a los chats genéricos de rol con IA (como *Old Greg's Tavern* o *AI Dungeon*), pero construida con **ingeniería real de RPG de mesa**:

1. **Libertad total de roleo:** el jugador puede jugar como héroe, mercenario cínico, villano o traicionar y combatir contra **cualquier PNJ del mundo** sin que la IA invente "armadura de guion" (*plot armor*) ni dé sermones morales fuera de personaje.
2. **Reglas D&D 5e Ágil deterministas (el código manda, la IA narra):** la IA **no** decide arbitrariamente si aciertas, cuánto daño haces o cuántas acciones tienes por turno. Un motor determinista en TypeScript + SQLite controla iniciativa, economía de acción, ventaja/desventaja automática, alcances, cobertura y estados; la IA solo actúa como **Árbitro JSON** (para evaluar situaciones abiertas) y **Narrador en streaming SSE**.
3. **Mundo vivo con memoria real:** cada PNJ tiene ficha 5e, 3 ejes de relación (**Confianza / Miedo / Respeto**), agenda y **recuerdos episódicos individuales** con Niebla de Información. Cada ciudad/asentamiento evoluciona con reputación, alerta de la guardia, orden, prosperidad, facciones y rumores que se propagan.
4. **Inmersión visual de juego AAA en el navegador:**
   - **Fuera de combate:** crónica literaria limpia y despejada en estilo *Latón, Oro y Liquid Glass* (`Ctrl+K` para abrir el Compendio/Wiki global y modales dedicados para la Ficha y el Equipo).
   - **En combate:** transición automática a un **Modo Tablero Táctico 3D** (estilo *Tabletop Simulator* + *Baldur's Gate 3*) con cuadrícula oficial de 5 pies, escenarios 3D procedurales por bioma, regla de distancias, pathfinding y soporte para importar **miniaturas 3D (`.glb`/`.gltf`)**, standees PNG y tapetes 2D.
5. **100% Local-First y Multi-Proveedor:** funciona en local con SQLite nativo (`node:sqlite`), compatible con **GPU local a 0 €** (LM Studio / Ollama — ideal con 12–16 GB VRAM), **Google Gemini API** (con `safetySettings` configurables), **OpenRouter** o **Modo Híbrido** (modelo rápido para Árbitro JSON + modelo local sin filtros para Narrador).

---

## Qué hemos construido hasta ahora

### 1. Motor D&D 5e Ágil (`src/lib/rules.ts`, `src/lib/srd5e.ts`)
- Modificadores, competencia, pericia (*Expertise*), CA dinámica, PG, PG temporales, Dados de Golpe, Espacios de Conjuro, descansos cortos/largos y subida de nivel por PX.
- **Ventaja / Desventaja automática 5e** (con cancelación oficial por estados y rasgos raciales), *Suerte de Mediano*, Percepción Pasiva, **Salvaciones contra Muerte** al llegar a 0 PG, críticos oficiales (dados de arma duplicados) y **Ataque Furtivo** de Pícaro.
- Evaluación justa de tiradas: el Árbitro no pide tiradas absurdas para conversaciones rutinarias o tics de roleo ambiental, y mantiene siempre el trasfondo del personaje en contexto.

### 2. Combate 2.0 + Tablero Táctico 3D (`src/lib/battlemap.ts`, `src/lib/combatEngine.ts`, `src/components/TacticalBattlemap3D.tsx`)
- **Cuadrícula oficial de 5 pies (1,5 m):** movimiento por pies restantes (`30 pies = 6 casillas`, `+30 pies` con *Correr/Dash*), pathfinding BFS en 8 direcciones rodeando obstáculos y **aviso visual rojo de Ataque de Oportunidad** antes de abandonar casillas amenazadas (evitable con *Destrabarse*).
- **Rangos reales de armas y Cobertura 3D:** calcula alcance real (5 pies CaC, 10 pies armas con alcance, 20/30 pies arrojadizas, 80/150 pies arcos/ballestas), desventaja a distancia en cuerpo a cuerpo o alcance largo, y **Cobertura por línea de visión** detrás de obstáculos 3D (`+2 CA` cobertura media / `+5 CA` tres cuartos).
- **Herramienta Regla (`Regla` o mantener `Alt`):** arco dorado desde tu miniatura midiendo pies, casillas, alcance y cobertura.
- **10 Biomas 3D Procedurales:** `tavern`, `warehouse` (con altillo elevado), `street`, `forest`, `dungeon`, `crypt`, `cave`, `camp`, `throne`, `bridge`, con props 3D modulares (mesas, barriles, cajas, columnas, árboles, muros, carretas, altares, agua) y hogueras/braseros con luz parpadeante.
- **Estudio de Mesa 3D (`Fichas 3D / Mapa`):**
  - Importación local de **modelos 3D `.glb` / `.gltf`** (`GLTFLoader` con auto-escalado y centrado sobre peana) o retratos **PNG/JPG tipo standee** para tu héroe o cualquier PNJ/enemigo (guardados en `data/assets/`).
  - Carga de **tapetes de mapa 2D** personalizados debajo de las fichas 3D y cambio de bioma al vuelo.
  - Modo **Mover fichas** (edición libre estilo Tabletop Simulator) y botón **Sincronizar enemigos y aliados (`↻`)** para detectar combatientes de la escena.
- **Economía de acción estricta:** Acción, Bonus, Movimiento en pies y Reacción controlados por código (imposible actuar infinitas veces en un turno). Hablar/provocar en el chat durante combate es **Acción Gratuita**.
- **Iniciativa, Sorpresa y Aliados:** orden estricto de iniciativa, omisión automática de turno en Ronda 1 por Sorpresa, soporte de PNJs aliados (`spawnAllies`) y IA táctica sobre cuadrícula para enemigos y compañeros.

### 3. Dados Poliédricos 3D con Físicas (`src/components/Dice3DCanvas.tsx`, `src/components/DiceRollerOverlay.tsx`)
- Dados modelados en Three.js (`d4`, `d6`, `d8`, `d10`/`d100`, `d12`, `d20`) con aristas doradas, caras numeradas y rebote físico.
- Doble dado simultáneo en tiradas con Ventaja/Desventaja y veredicto Éxito/Fallo únicamente cuando existe CD real.

### 4. Simulación de Mundo, Memoria y Retroceso Atómico (`src/lib/db.ts`, `src/lib/simulation.ts`, `src/lib/memory.ts`)
- **Snapshots atómicos en SQLite (`Deshacer`):** guarda un *Quick-Save* completo antes de cada acción (hasta 25 pasos atrás) y restaura atómicamente campaña, combate, ficha, PNJs, misiones, ubicaciones, relojes, compañeros, capítulos, mensajes e índice FTS5 para que el retroceso jamás desincronice el combate ni "raye" a la IA.
- **Memoria a largo plazo:** índice SQLite **FTS5** (`messages_fts`) + capítulos episódicos resumidos.
- **Niebla de información:** separa PNJs presentes en la escena de PNJs lejanos y propaga rumores / relojes de recompensa con el paso del tiempo.

### 5. UI Inmersiva, Audio y Portabilidad
- Estética **Latón, Oro y Liquid Glass** (`src/app/globals.css`).
- **Compendio / Wiki global (`Ctrl+K`)** ([CompendiumModal.tsx](src/components/CompendiumModal.tsx)) y **Modal de Ficha y Equipo** ([CharacterModal.tsx](src/components/CharacterModal.tsx)).
- **Hiperenlaces de lore con tooltips** en la crónica ([RichChronicleText.tsx](src/components/RichChronicleText.tsx)) y meta-comandos silenciosos (`/ooc`, `/roll`, `/nota`).
- **Audio ambiental procedural** vía Web Audio API (`src/lib/ambientAudio.ts`), i18n **ES/EN** (`src/lib/i18n.ts`) y exportación/importación completa en `.grimoire.json`.

---

## Arquitectura del Proyecto

```text
src/
├── app/
│   ├── api/
│   │   ├── assets/                 # Subida y servido local de .glb/.gltf/PNG en data/assets/
│   │   ├── campaigns/              # CRUD de campañas, turnos SSE, tiradas, combate 2.0 y transfer .grimoire.json
│   │   └── settings/               # Configuración multi-proveedor IA y listado de modelos
│   ├── globals.css                 # Tema Brass & Gold + Liquid Glass
│   └── page.tsx                    # Entrada principal (Lobby / Mesa / Ajustes)
├── components/
│   ├── TacticalBattlemap3D.tsx     # Motor 3D Three.js (Tablero 5ft, props, GLTFLoader, Regla, Estudio)
│   ├── TabletopView.tsx            # Vista principal (Crónica inmersiva <-> Modo Tablero 3D en combate)
│   ├── CombatActionDock.tsx        # Barra táctica estilo BG3 (Acción, Bonus, Pies, Reacción, Fin de Turno)
│   ├── InitiativeRibbon.tsx        # Cinta de iniciativa y ronda
│   ├── Dice3DCanvas.tsx            # Dados poliédricos 3D en Three.js
│   ├── CompendiumModal.tsx         # Buscador Wiki global (Ctrl+K)
│   ├── CharacterModal.tsx          # Ficha D&D 5e y equipamiento
│   └── RichChronicleText.tsx       # Resaltado interactivo de PNJs, lugares y objetos en el chat
└── lib/
    ├── battlemap.ts                # Cuadrícula 5ft, pathfinding BFS, alcances, cobertura LoS y 10 biomas
    ├── combatEngine.ts             # FSM determinista de Combate 2.0 (iniciativa, AoO, IA táctica)
    ├── rules.ts / srd5e.ts         # Motor de reglas D&D 5e Ágil
    ├── simulation.ts               # Simulación de ciudades, rumores y mentes de PNJs
    ├── memory.ts                   # Búsqueda de memoria a largo plazo y capítulos
    ├── db.ts                       # SQLite nativo (node:sqlite), FTS5 y snapshots atómicos
    └── ai/
        ├── engine.ts               # Orquestador Árbitro JSON + Narrador SSE + guardrails anti-plot-armor
        └── providers.ts            # Adaptadores LM Studio, Ollama, Gemini API y OpenRouter
```

---

## Cómo continuar en otro equipo (Inicio rápido)

### Requisitos
- **Node.js 22.5+** (recomendado Node 24/26; usa `node:sqlite` nativo, **sin Docker ni compilación C++**).
- Una API key de **Google Gemini** / **OpenRouter** o un servidor local de **LM Studio** / **Ollama**.

### Instalación y ejecución
```bash
git clone https://github.com/alejandrogt7/grimoire.git
cd grimoire
npm install
npm run dev
```

Para producción local:
```bash
npm run build
npm run start
```

Abre `http://localhost:3000`, pulsa **Ajustes IA** para configurar tu proveedor/API key y empieza a jugar (o importa tu partida exportada en `.grimoire.json`).

> **Seguridad:** La carpeta `data/` (donde se guarda `grimoire.db` con tus partidas y tu API key local, así como `data/assets/`) está en `.gitignore` y **no se sube nunca a GitHub**. Para llevarte una campaña a otro PC, usa el botón **Exportar `.grimoire.json`** dentro de la app e impórtalo en el equipo destino.

### Scripts de verificación
```bash
npm run typecheck   # Validación estricta de TypeScript (tsc --noEmit)
npm test            # 17 tests unitarios (reglas 5e, simulación, combate 5ft, memoria)
npm run build       # Compilación de producción Next.js
```

---

## Siguientes pasos / Roadmap sugerido

- [ ] **Conjuros en el Tablero 3D:** lanzar hechizos con plantillas visuales de área (esfera de *Bola de Fuego*, cono de *Manos Ardientes*, línea de *Relámpago*) y salvaciones automáticas.
- [ ] **Cambio de arma rápido en combate:** alternar entre arma cuerpo a cuerpo y arco/ballesta desde el Dock de Combate actualizando el anillo de alcance 3D al instante.
- [ ] **Generador de props 3D custom por el Árbitro:** permitir que el JSON del Árbitro coloque props específicos en coordenadas `(x, y)` y desniveles según la escena narrada.
- [ ] **Editor de escenario 3D:** añadir/borrar obstáculos y pintar terreno difícil o fuego en vivo sobre la cuadrícula.
- [ ] **Librería de miniaturas `.glb` por defecto:** añadir modelos 3D ligeros preempaquetados para razas/clases y monstruos clásicos.
- [ ] **Campañas cooperativas / multijugador local o WebSocket** (fase futura).

---

## Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](./LICENSE) y [CONTRIBUTING.md](./CONTRIBUTING.md).
