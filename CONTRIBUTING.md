# Contribuyendo a Grimoire

¡Gracias por tu interés en mejorar **Grimoire**! Este proyecto busca construir el simulador de campaña D&D 5e Ágil en solitario de código abierto más sólido, rápido y libre.

## Principios de Arquitectura

1. **El código manda en las reglas; la IA narra:** nunca delegues cálculos de PG, CA, dados, espacios de conjuro o inventario a texto libre de un LLM.
2. **Local-first y sin ataduras:** cualquier funcionalidad nueva debe funcionar con SQLite local y soportar tanto modelos locales (LM Studio / Ollama) como APIs en la nube (Gemini / OpenRouter).
3. **Niebla de información:** cada PNJ solo conoce lo que presenció o está registrado en sus recuerdos.

## Flujo de desarrollo

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Antes de abrir un Pull Request, asegúrate de que `npm run typecheck`, `npm test` y `npm run build` pasen sin errores.
