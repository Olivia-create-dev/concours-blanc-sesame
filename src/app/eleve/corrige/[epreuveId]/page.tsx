import { Circle, CircleCheck, CircleX } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";

// Corrigé d'une épreuve pour l'élève : visible seulement après la clôture du concours
export default async function PageCorrige({ params }: { params: Promise<{ epreuveId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/connexion");
  const epreuveId = Number((await params).epreuveId);

  // L'élève doit avoir rendu une copie, et le concours doit être clos
  const copie = (await pool.query(
    `SELECT cp.id, m.nom AS matiere, c.nom AS concours, c.statut
     FROM copies cp JOIN epreuves e ON e.id = cp.epreuve_id JOIN matieres m ON m.id = e.matiere_id
     JOIN concours c ON c.id = e.concours_id
     WHERE cp.epreuve_id = $1 AND cp.eleve_id = $2 AND cp.rendue_le IS NOT NULL`,
    [epreuveId, session.userId]
  )).rows[0];
  if (!copie || copie.statut !== "clos") redirect("/eleve");

  const questions = (await pool.query(
    `SELECT q.numero, q.enonce, q.choix_a, q.choix_b, q.choix_c, q.choix_d, q.bonne_reponse, q.explication, r.choix
     FROM questions q LEFT JOIN reponses r ON r.question_id = q.id AND r.copie_id = $2
     WHERE q.epreuve_id = $1 ORDER BY q.numero`,
    [epreuveId, copie.id]
  )).rows;

  const bonnes = questions.filter((q) => q.choix && q.choix === q.bonne_reponse).length;
  const fausses = questions.filter((q) => q.choix && q.choix !== q.bonne_reponse).length;
  const vides = questions.length - bonnes - fausses;

  return (
    <main className="flex-1 bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-4">
        <Link href="/eleve" className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-sm transition hover:bg-slate-50">
          Retour à mon espace
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Corrigé : {copie.matiere}</h1>
        <p className="text-sm text-slate-600">
          {copie.concours}. <CircleCheck className="inline text-green-700 size-4 align-[-3px]" /> {bonnes} bonne{bonnes > 1 ? "s" : ""} réponse{bonnes > 1 ? "s" : ""},
          {" "}<CircleX className="inline text-red-600 size-4 align-[-3px]" /> {fausses} fausse{fausses > 1 ? "s" : ""}, <Circle className="inline text-slate-400 size-4 align-[-3px]" /> {vides} sans réponse.
        </p>

        {questions.map((q) => {
          const statut = !q.choix
            ? <Circle className="inline text-slate-400 size-4 align-[-3px]" aria-label="Sans réponse" />
            : q.choix === q.bonne_reponse
              ? <CircleCheck className="inline text-green-700 size-4 align-[-3px]" aria-label="Bonne réponse" />
              : <CircleX className="inline text-red-600 size-4 align-[-3px]" aria-label="Réponse fausse" />;
          return (
            <article key={q.numero} className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
              <p className="font-medium">{statut} Question {q.numero}. {q.enonce}</p>
              <ul className="space-y-1 text-sm">
                {(["A", "B", "C", "D"] as const).map((lettre) => {
                  const bonne = lettre === q.bonne_reponse;
                  const choisie = lettre === q.choix;
                  return (
                    <li key={lettre}
                      className={`rounded px-2 py-1 ${bonne ? "bg-green-50 font-semibold text-green-800" : choisie ? "bg-red-50 text-red-700" : ""}`}>
                      {lettre}) {q[`choix_${lettre.toLowerCase()}` as "choix_a"]}
                      {bonne && " (bonne réponse)"}
                      {choisie && !bonne && " (votre réponse)"}
                      {choisie && bonne && ", votre réponse"}
                    </li>
                  );
                })}
              </ul>
              {q.explication && <p className="text-sm text-slate-600"><span className="font-medium">Explication : </span>{q.explication}</p>}
            </article>
          );
        })}
      </div>
    </main>
  );
}
