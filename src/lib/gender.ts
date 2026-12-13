import { CharacterGender } from "@/types/game";

export const GENDER_OPTIONS: Array<{ id: CharacterGender; label: string }> = [
  { id: "female", label: "Mujer" },
  { id: "male", label: "Hombre" },
  { id: "neutral", label: "Sin especificar" },
];

export function genderLabel(gender?: CharacterGender): string {
  return GENDER_OPTIONS.find((g) => g.id === gender)?.label ?? "";
}

/**
 * How the DM must refer to the hero. Spanish marks gender everywhere (cansada/cansado, la/el viajera/o),
 * so this goes to every prompt that describes the character. Old characters without it get nothing.
 */
export function genderRule(gender?: CharacterGender): string {
  if (gender === "female")
    return "Es una mujer: habla de ella y concuerda en femenino (ella, la viajera, cansada, «señora»).";
  if (gender === "male")
    return "Es un hombre: habla de él y concuerda en masculino (él, el viajero, cansado, «señor»).";
  if (gender === "neutral")
    return "Prefiere no marcar su género: evita el masculino y el femenino al referirte a su personaje (usa su nombre o giros neutros).";
  return "";
}
