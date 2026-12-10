import "server-only";
import type { Lettre } from "@/lib/import-corrige";

// Ce que l'IA renvoie : pour chaque question, la lettre qu'elle explique et son explication
export type ExplicationsRedigees = { explications: { numero: number; reponse: Lettre; explication: string }[] };

export type AnomaliesExplications = { bloquantes: string[]; avertissements: string[] };

// Question envoyée à l'IA, avec la bonne réponse déjà validée par l'équipe
export type QuestionAExpliquer = { numero: number; bonne_reponse: Lettre };

export const SCHEMA_EXPLICATIONS = {
  type: "object",
  additionalProperties: false,
  required: ["explications"],
  properties: {
    explications: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["numero", "reponse", "explication"],
        properties: {
          numero: { type: "integer" },
          reponse: { type: "string", enum: ["A", "B", "C", "D"] },
          explication: { type: "string" },
        },
      },
    },
  },
};

export const INSTRUCTIONS_EXPLICATIONS = `Tu es professeur. Tu reçois des questions de QCM avec leur bonne réponse, déjà validée par l'équipe pédagogique.
Pour chaque question, rédige une explication destinée à un élève qui corrige sa copie.
Règles :
- La bonne réponse donnée est imposée : ne la remets jamais en cause et ne propose pas une autre lettre.
- Recopie dans "reponse" la lettre que tu expliques.
- Une ou deux phrases courtes, en français, qui disent pourquoi cette réponse est juste.
- N'invente aucun fait qui ne découle pas de la question ou du texte fourni.`;

// Contrôles du code : une explication par question attendue, et toujours pour la bonne réponse validée
export function controlerExplications(redigees: ExplicationsRedigees, attendues: QuestionAExpliquer[]): AnomaliesExplications {
  const bloquantes: string[] = [];
  const avertissements: string[] = [];
  const numeros = redigees.explications.map((e) => e.numero);

  const manquantes = attendues.filter((q) => !numeros.includes(q.numero)).map((q) => q.numero);
  if (manquantes.length) bloquantes.push(`Explications manquantes : questions ${manquantes.join(", ")}.`);
  const doublons = numeros.filter((n, i) => numeros.indexOf(n) !== i);
  if (doublons.length) bloquantes.push(`Explications en double : questions ${[...new Set(doublons)].join(", ")}.`);
  const inconnues = numeros.filter((n) => !attendues.some((q) => q.numero === n));
  if (inconnues.length) bloquantes.push(`Questions qui n'en demandaient pas : ${inconnues.join(", ")}.`);

  for (const e of redigees.explications) {
    const attendue = attendues.find((q) => q.numero === e.numero);
    if (!e.explication.trim()) bloquantes.push(`Question ${e.numero} : explication vide.`);
    // Garde-fou : une explication qui justifie une autre lettre que la bonne réponse est refusée
    if (attendue && e.reponse !== attendue.bonne_reponse) {
      bloquantes.push(`Question ${e.numero} : l'IA explique la réponse ${e.reponse} au lieu de ${attendue.bonne_reponse}. Réécrivez ou effacez cette explication.`);
    }
  }
  return { bloquantes, avertissements };
}
