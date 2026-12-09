import "server-only";

export type Lettre = "A" | "B" | "C" | "D";

// Ce que l'IA doit renvoyer pour un corrigé
export type CorrigeExtrait = {
  reponses: { numero: number; reponse: Lettre; explication: string | null }[];
  errata: { numero: number; ancienne: Lettre; nouvelle: Lettre }[];
};

// Ce que l'IA renvoie quand elle répond seule aux questions (double vérification)
export type VerificationIA = { reponses: { numero: number; reponse: Lettre; justification: string }[] };

export type Ecart = { numero: number; corrige: Lettre; ia: Lettre; justification: string };
export type AnomaliesCorrige = { bloquantes: string[]; avertissements: string[]; ecarts: Ecart[] };

const lettre = { type: "string", enum: ["A", "B", "C", "D"] };

export const SCHEMA_CORRIGE = {
  type: "object",
  additionalProperties: false,
  required: ["reponses", "errata"],
  properties: {
    reponses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["numero", "reponse", "explication"],
        properties: { numero: { type: "integer" }, reponse: lettre, explication: { type: ["string", "null"] } },
      },
    },
    errata: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["numero", "ancienne", "nouvelle"],
        properties: { numero: { type: "integer" }, ancienne: lettre, nouvelle: lettre },
      },
    },
  },
};

export const INSTRUCTIONS_CORRIGE = `Tu reçois le texte brut extrait d'un corrigé de QCM (réponses A, B, C ou D).
Range-le dans le JSON demandé.
Règles :
- Une entrée par question, avec son numéro et la lettre de la bonne réponse.
- Le corrigé peut être une grille en plusieurs colonnes : associe chaque numéro à la lettre écrite juste après lui, jamais à sa position dans la ligne.
- Recopie l'explication telle qu'elle est écrite ; s'il n'y en a pas, mets null. N'invente aucune explication.
- Si le document contient un erratum (correction d'une réponse), la réponse finale est celle de l'erratum, et tu le signales dans "errata" avec l'ancienne et la nouvelle lettre.
- N'invente rien.`;

export const SCHEMA_VERIFICATION = {
  type: "object",
  additionalProperties: false,
  required: ["reponses"],
  properties: {
    reponses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["numero", "reponse", "justification"],
        properties: { numero: { type: "integer" }, reponse: lettre, justification: { type: "string" } },
      },
    },
  },
};

export const INSTRUCTIONS_VERIFICATION = `Tu es un correcteur. Tu reçois les questions d'un QCM (une seule bonne réponse par question).
Réponds toi-même à chaque question, sans aide extérieure.
Pour chaque question : la lettre de la réponse que tu juges juste et une justification d'une phrase courte.`;

// Contrôles du code, puis comparaison avec les réponses données seule par l'IA
export function controlerCorrige(corrige: CorrigeExtrait, nbAttendu: number, verification: VerificationIA): AnomaliesCorrige {
  const bloquantes: string[] = [];
  const avertissements: string[] = [];
  const numeros = corrige.reponses.map((r) => r.numero);

  if (corrige.reponses.length !== nbAttendu) {
    bloquantes.push(`${corrige.reponses.length} réponses trouvées pour ${nbAttendu} questions.`);
  }
  const manquants = Array.from({ length: nbAttendu }, (_, i) => i + 1).filter((n) => !numeros.includes(n));
  if (manquants.length) bloquantes.push(`Réponses manquantes : questions ${manquants.join(", ")}.`);
  const doublons = numeros.filter((n, i) => numeros.indexOf(n) !== i);
  if (doublons.length) bloquantes.push(`Réponses en double : questions ${[...new Set(doublons)].join(", ")}.`);

  for (const e of corrige.errata) {
    avertissements.push(`Erratum appliqué, question ${e.numero} : ${e.ancienne} remplacée par ${e.nouvelle}.`);
  }

  const ecarts: Ecart[] = [];
  for (const r of corrige.reponses) {
    const ia = verification.reponses.find((v) => v.numero === r.numero);
    if (ia && ia.reponse !== r.reponse) {
      ecarts.push({ numero: r.numero, corrige: r.reponse, ia: ia.reponse, justification: ia.justification });
    }
  }
  return { bloquantes, avertissements, ecarts };
}
