"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { enregistrerReponse, rendreCopie, type Choix } from "@/app/actions/copie";

type Question = {
  id: number;
  numero: number;
  contexte_id: number | null;
  enonce: string;
  choix_a: string;
  choix_b: string;
  choix_c: string;
  choix_d: string;
};
type Contexte = { id: number; titre: string | null; contenu: string };

const LETTRES: Choix[] = ["A", "B", "C", "D"];

// Écran de composition : questions, chrono et rendu de la copie
export default function Copie(props: {
  copieId: number;
  matiere: string;
  fin: string;
  serveurMaintenant: number;
  questions: Question[];
  contextes: Contexte[];
  reponsesInitiales: Record<number, Choix | null>;
}) {
  const { copieId, matiere, fin, serveurMaintenant, questions, contextes } = props;
  const [reponses, setReponses] = useState(props.reponsesInitiales);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [ecart] = useState(() => serveurMaintenant - Date.now()); // corrige une horloge d'ordinateur décalée
  const [reste, setReste] = useState(() => new Date(fin).getTime() - serveurMaintenant);
  const dejaRendue = useRef(false);

  // Chrono : à zéro, la copie est rendue automatiquement
  useEffect(() => {
    const minuteur = setInterval(() => {
      const r = new Date(fin).getTime() - (Date.now() + ecart);
      setReste(r);
      if (r <= 0 && !dejaRendue.current) {
        dejaRendue.current = true;
        clearInterval(minuteur);
        rendreCopie(copieId, "auto");
      }
    }, 1000);
    return () => clearInterval(minuteur);
  }, [fin, ecart, copieId]);

  // Enregistre le choix dès le clic (null = effacer la réponse)
  async function choisir(questionId: number, choix: Choix | null) {
    const avant = reponses[questionId] ?? null;
    setReponses((r) => ({ ...r, [questionId]: choix }));
    const resultat = await enregistrerReponse(copieId, questionId, choix);
    if (!resultat.ok) {
      setReponses((r) => ({ ...r, [questionId]: avant }));
      setErreur(resultat.erreur);
    } else {
      setErreur(null);
    }
  }

  const nbRepondues = Object.values(reponses).filter(Boolean).length;
  const s = Math.max(0, Math.floor(reste / 1000));
  const chrono = `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const contexteParId = new Map(contextes.map((c) => [c.id, c]));

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 p-4">
          <div>
            <h1 className="font-bold">{matiere}</h1>
            <p className="text-sm text-slate-500">{nbRepondues} / {questions.length} réponses</p>
          </div>
          <p className={`font-mono text-2xl ${s < 300 ? "text-red-600" : ""}`}>{chrono}</p>
          {confirmation ? (
            <div className="flex gap-2">
              <button onClick={() => setConfirmation(false)} className="rounded-lg border px-3 py-2 text-sm">Annuler</button>
              <button onClick={() => { dejaRendue.current = true; rendreCopie(copieId, "manuel"); }}
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white">Confirmer le rendu</button>
            </div>
          ) : (
            <button onClick={() => setConfirmation(true)} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">
              Rendre ma copie
            </button>
          )}
        </div>
        {erreur && <p role="alert" className="bg-red-50 p-2 text-center text-sm text-red-700">{erreur}</p>}
      </header>

      <div className="mx-auto max-w-3xl space-y-4 p-4">
        {/* Accès rapide aux questions (en couleur : déjà répondue) */}
        <nav className="flex flex-wrap gap-1">
          {questions.map((q) => (
            <a key={q.id} href={`#q-${q.numero}`}
              className={`w-9 rounded py-1 text-center text-xs ${reponses[q.id] ? "bg-slate-900 text-white" : "bg-white"}`}>
              {q.numero}
            </a>
          ))}
        </nav>

        {questions.map((q, i) => {
          const contexte = q.contexte_id ? contexteParId.get(q.contexte_id) : undefined;
          const nouveauContexte = contexte && questions[i - 1]?.contexte_id !== q.contexte_id;
          return (
            <Fragment key={q.id}>
              {/* Texte partagé, affiché avant la première question qui l'utilise */}
              {nouveauContexte && (
                <section className="rounded-xl border border-slate-300 bg-amber-50 p-5">
                  {contexte.titre && <h2 className="mb-2 font-semibold">{contexte.titre}</h2>}
                  <p className="whitespace-pre-line text-sm leading-relaxed">{contexte.contenu}</p>
                </section>
              )}

              <article id={`q-${q.numero}`} className="scroll-mt-28 rounded-xl bg-white p-5 shadow-sm">
                <p className="mb-3 font-medium">
                  <span className="text-slate-500">Question {q.numero}.</span> {q.enonce}
                </p>
                <div className="grid gap-2">
                  {LETTRES.map((lettre) => {
                    const texte = q[`choix_${lettre.toLowerCase()}` as "choix_a"];
                    const choisi = reponses[q.id] === lettre;
                    return (
                      <button key={lettre} onClick={() => choisir(q.id, lettre)}
                        className={`rounded-lg border px-3 py-2 text-left text-sm ${choisi ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 hover:bg-slate-50"}`}>
                        <span className="font-semibold">{lettre})</span> {texte}
                      </button>
                    );
                  })}
                </div>
                {reponses[q.id] && (
                  <button onClick={() => choisir(q.id, null)} className="mt-2 text-xs text-slate-500 underline">
                    Effacer ma réponse
                  </button>
                )}
              </article>
            </Fragment>
          );
        })}
      </div>
    </main>
  );
}
