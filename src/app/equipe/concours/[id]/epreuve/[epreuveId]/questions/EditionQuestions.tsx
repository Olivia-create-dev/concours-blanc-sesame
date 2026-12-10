"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { enregistrerQuestions } from "@/app/actions/import";

type Question = {
  numero: number;
  enonce: string;
  choix_a: string;
  choix_b: string;
  choix_c: string;
  choix_d: string;
  bonne_reponse: string | null;
  explication: string | null;
};

const CHAMPS = [
  ["choix_a", "A"],
  ["choix_b", "B"],
  ["choix_c", "C"],
  ["choix_d", "D"],
] as const;

// Modification des énoncés et des choix ; la bonne réponse ne change que sur les questions en écart
export default function EditionQuestions({ concoursId, epreuveId, questions, verrouille, ecarts }: {
  ecarts: number[]; // questions signalées par la double vérification : seule leur bonne réponse est modifiable
  concoursId: number;
  epreuveId: number;
  questions: Question[];
  verrouille: boolean;
}) {
  const [etat, action, enCours] = useActionState(enregistrerQuestions, undefined);

  return (
    // Envoi manuel : le formulaire garde ce qui a été saisi si l'enregistrement est refusé
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="epreuveId" value={epreuveId} />
      <fieldset disabled={verrouille} className="space-y-3">
        {questions.map((q) => (
          <div key={q.numero} className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">Question {q.numero}</p>
            <textarea name={`q${q.numero}_enonce`} defaultValue={q.enonce} rows={2}
              className="w-full rounded border border-slate-300 p-2 text-sm" />
            {CHAMPS.map(([champ, lettre]) => (
              <label key={champ} className="flex items-center gap-2 text-sm">
                <span className={`w-5 font-semibold ${q.bonne_reponse === lettre ? "text-green-700" : ""}`}>{lettre})</span>
                <input name={`q${q.numero}_${champ}`} defaultValue={q[champ]}
                  className={`flex-1 rounded border px-2 py-1 ${q.bonne_reponse === lettre ? "border-green-600 bg-green-50" : "border-slate-300"}`} />
              </label>
            ))}
            <p className="text-sm">
              <span className="font-medium">Bonne réponse : </span>
              {q.bonne_reponse && ecarts.includes(q.numero) ? (
                <>
                  <select name={`q${q.numero}_bonne_reponse`} defaultValue={q.bonne_reponse} className="rounded border border-red-300 px-2 py-1">
                    {["A", "B", "C", "D"].map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <span className="ml-2 text-xs text-red-700"><TriangleAlert className="mr-1 inline size-3.5 align-[-2px]" />écart signalé par la double vérification</span>
                </>
              ) : (
                q.bonne_reponse ?? <span className="text-slate-400">pas encore de corrigé</span>
              )}
            </p>
            {q.explication && <p className="text-sm text-slate-600"><span className="font-medium">Explication : </span>{q.explication}</p>}
          </div>
        ))}
      </fieldset>

      {!verrouille && (
        <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-200 bg-slate-100 py-3">
          <button type="submit" disabled={enCours}
            className="rounded-lg bg-slate-900 px-5 py-2 font-medium text-white transition hover:bg-slate-700 active:scale-95 disabled:opacity-60">
            {enCours ? "Enregistrement…" : "Enregistrer les modifications"}
          </button>
          {etat?.message && <span role="alert" className={`text-sm ${etat.ok ? "text-green-700" : "text-red-600"}`}>{etat.message}</span>}
          {etat?.ok && (
            <Link href={`/equipe/concours/${concoursId}`}
              className="ml-auto rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium transition hover:bg-slate-50 active:scale-95">
              Retour au tableau de bord
            </Link>
          )}
        </div>
      )}
    </form>
  );
}
