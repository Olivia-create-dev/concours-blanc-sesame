"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";

// Page affichée à la place d'une erreur brute (coupure réseau, base injoignable) : message clair et bouton pour réessayer
export default function Erreur({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();

  // Recharge les données du serveur, puis réaffiche la page
  function reessayer() {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-slate-100 p-6 text-slate-900">
      <div className="max-w-md space-y-4 rounded-xl bg-white p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">Un problème de connexion est survenu</h1>
        <p className="text-sm text-slate-600">
          Le serveur n&apos;a pas pu charger la page. Vos réponses déjà enregistrées ne sont pas perdues.
        </p>
        <button type="button" onClick={reessayer}
          className="rounded-lg bg-slate-900 px-5 py-2 font-medium text-white transition hover:bg-slate-700 active:scale-95">
          Réessayer
        </button>
      </div>
    </main>
  );
}
