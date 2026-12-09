import "server-only";
import OpenAI from "openai";
import { extractText } from "unpdf";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

type Effort = "none" | "low" | "medium" | "high";

// Étape 1 : le code extrait le texte du PDF (l'IA ne lit jamais le fichier elle-même)
export async function extraireTextePdf(fichier: File) {
  const contenu = new Uint8Array(await fichier.arrayBuffer());
  const { text } = await extractText(contenu, { mergePages: true });
  return text;
}

// Étape 2 : l'IA range le texte dans un JSON qui respecte obligatoirement le schéma donné
export async function demanderJson<T>(params: {
  nom: string;
  instructions: string;
  texte: string;
  schema: Record<string, unknown>;
  effort?: Effort;
}): Promise<T> {
  const reponse = await client.responses.create({
    model: process.env.OPENAI_MODEL ?? "gpt-6-luna",
    reasoning: { effort: params.effort ?? "low" },
    instructions: params.instructions,
    input: params.texte,
    text: { format: { type: "json_schema", name: params.nom, schema: params.schema, strict: true } },
  });
  return JSON.parse(reponse.output_text) as T;
}
