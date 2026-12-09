import "server-only";

// Ce que l'IA doit renvoyer pour un sujet
export type SujetExtrait = {
  contextes: { ref: string; titre: string | null; contenu: string }[];
  questions: {
    numero: number;
    contexte_ref: string | null;
    enonce: string;
    choix_a: string;
    choix_b: string;
    choix_c: string;
    choix_d: string;
  }[];
};

export type Anomalies = { bloquantes: string[]; avertissements: string[] };

const texteObligatoire = { type: "string" };
const texteOuVide = { type: ["string", "null"] };

// Schéma JSON imposé à l'IA (mode strict : tous les champs obligatoires, aucun champ en plus)
export const SCHEMA_SUJET = {
  type: "object",
  additionalProperties: false,
  required: ["contextes", "questions"],
  properties: {
    contextes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "titre", "contenu"],
        properties: { ref: texteObligatoire, titre: texteOuVide, contenu: texteObligatoire },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["numero", "contexte_ref", "enonce", "choix_a", "choix_b", "choix_c", "choix_d"],
        properties: {
          numero: { type: "integer" },
          contexte_ref: texteOuVide,
          enonce: texteObligatoire,
          choix_a: texteObligatoire,
          choix_b: texteObligatoire,
          choix_c: texteObligatoire,
          choix_d: texteObligatoire,
        },
      },
    },
  },
};

export const INSTRUCTIONS_SUJET = `Tu reçois le texte brut extrait d'un sujet de QCM (4 choix A, B, C, D par question).
Range-le dans le JSON demandé.
Règles :
- Recopie fidèlement l'énoncé et les 4 choix, sans reformuler, corriger ni traduire.
- Ignore les en-têtes, pieds de page, numéros de page et consignes générales.
- Quand plusieurs questions s'appuient sur un même texte ou dossier de documents, mets ce texte une seule fois dans "contextes" (ref courte, par exemple "doc1") et indique cette ref dans "contexte_ref" des questions concernées. Sinon, contexte_ref vaut null.
- Recopie un tableau ligne par ligne, avec les colonnes séparées par " | ".
- N'invente rien : si un élément est absent ou illisible, mets une chaîne vide.`;

// Étape 3 : contrôles automatiques faits par le code, sans IA
export function controlerSujet(sujet: SujetExtrait, nbAttendu: number): Anomalies {
  const bloquantes: string[] = [];
  const avertissements: string[] = [];
  const numeros = sujet.questions.map((q) => q.numero);

  if (sujet.questions.length !== nbAttendu) {
    bloquantes.push(`${sujet.questions.length} questions trouvées pour ${nbAttendu} attendues.`);
  }

  const manquants = Array.from({ length: nbAttendu }, (_, i) => i + 1).filter((n) => !numeros.includes(n));
  if (manquants.length) bloquantes.push(`Numéros manquants : ${manquants.join(", ")}.`);

  const doublons = numeros.filter((n, i) => numeros.indexOf(n) !== i);
  if (doublons.length) bloquantes.push(`Numéros en double : ${[...new Set(doublons)].join(", ")}.`);

  const refs = new Set(sujet.contextes.map((c) => c.ref));
  for (const q of sujet.questions) {
    const choix = [q.choix_a, q.choix_b, q.choix_c, q.choix_d];
    if (!q.enonce.trim()) bloquantes.push(`Question ${q.numero} : énoncé vide.`);
    if (choix.some((c) => !c.trim())) bloquantes.push(`Question ${q.numero} : un choix est vide.`);
    if (new Set(choix.map((c) => c.trim())).size < 4) avertissements.push(`Question ${q.numero} : deux choix identiques.`);
    if (q.contexte_ref && !refs.has(q.contexte_ref)) bloquantes.push(`Question ${q.numero} : texte partagé introuvable.`);
  }

  return { bloquantes, avertissements };
}
