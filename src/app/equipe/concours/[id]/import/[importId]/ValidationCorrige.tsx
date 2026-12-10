"use client";

import { Check, TriangleAlert } from "lucide-react";
import { startTransition, useActionState } from "react";
import { validerCorrige } from "@/app/actions/import";
import type { Ecart } from "@/lib/import-corrige";

type Ligne = { numero: number; enonce: string; choix: string[]; reponse: string; explication: string | null };

// Relecture du corrigé : seules les questions en écart avec l'IA demandent une décision
export default function ValidationCorrige({ importId, lignes, ecarts }: { importId: number; lignes: Ligne[]; ecarts: Ecart[] }) {
  const [etat, action, enCours] = useActionState(validerCorrige, undefined);
  const ecartParNumero = new Map(ecarts.map((e) => [e.numero, e]));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="importId" value={importId} />
      <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">N°</th>
              <th className="p-3">Question</th>
              <th className="p-3">Corrigé du professeur</th>
              <th className="p-3">Réponse de l&apos;IA</th>
              <th className="p-3">Réponse retenue</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => {
              const ecart = ecartParNumero.get(l.numero);
              return (
                <tr key={l.numero} className={`border-t border-slate-100 align-top ${ecart ? "bg-red-50" : ""}`}>
                  <td className="p-3 font-semibold">{l.numero}</td>
                  <td className="p-3">
                    {l.enonce}
                    {/* Sur une ligne en écart, les 4 choix en toutes lettres pour trancher d'un coup d'œil */}
                    {ecart && (
                      <ul className="mt-2 space-y-0.5 text-xs">
                        {["A", "B", "C", "D"].map((lettre, i) => (
                          <li key={lettre} className={lettre === l.reponse ? "font-semibold text-slate-900" : lettre === ecart.ia ? "font-semibold text-red-700" : "text-slate-600"}>
                            {lettre}) {l.choix[i]}
                            {lettre === l.reponse && " (corrigé du professeur)"}
                            {lettre === ecart.ia && " (réponse de l'IA)"}
                          </li>
                        ))}
                      </ul>
                    )}
                    {l.explication && <p className="mt-1 text-xs text-slate-500">Explication : {l.explication}</p>}
                  </td>
                  <td className="p-3 font-mono">{l.reponse}</td>
                  <td className="p-3">
                    {ecart ? (
                      <>
                        <span className="font-mono font-semibold text-red-700"><TriangleAlert className="mr-1 inline size-4 align-[-3px]" />{ecart.ia}</span>
                        <p className="mt-1 text-xs text-slate-600">{ecart.justification}</p>
                      </>
                    ) : (
                      <span className="text-green-700"><Check className="mr-1 inline size-4 align-[-3px]" />d&apos;accord</span>
                    )}
                  </td>
                  <td className="p-3">
                    {ecart ? (
                      <select name={`q${l.numero}_reponse`} defaultValue={l.reponse} className="rounded border border-red-300 px-2 py-1">
                        {["A", "B", "C", "D"].map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    ) : (
                      <span className="font-mono">{l.reponse}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-200 bg-slate-100 py-3">
        <button type="submit" disabled={enCours}
          className="rounded-lg bg-green-700 px-5 py-2 font-medium text-white transition hover:bg-green-600 active:scale-95 disabled:opacity-60">
          {enCours ? "Enregistrement…" : "Valider le corrigé"}
        </button>
        {etat?.erreur && <span role="alert" className="text-sm text-red-600">{etat.erreur}</span>}
      </div>
    </form>
  );
}
