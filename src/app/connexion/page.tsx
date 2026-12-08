"use client";

import { useActionState } from "react";
import { seConnecter } from "@/app/actions/auth";

// Écran de connexion commun à l'équipe et aux élèves
export default function PageConnexion() {
  const [etat, action, enCours] = useActionState(seConnecter, undefined);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form action={action} className="w-full max-w-sm space-y-5 rounded-xl bg-white p-8 text-slate-900 shadow">
        <div>
          <h1 className="text-2xl font-bold">Hello Prépa</h1>
          <p className="text-sm text-slate-500">Concours blanc SESAME en ligne</p>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Email</span>
          <input name="email" type="email" required autoComplete="email"
            className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Mot de passe ou code d&apos;accès</span>
          <input name="secret" type="password" required autoComplete="current-password"
            className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>

        {etat?.erreur && <p role="alert" className="text-sm text-red-600">{etat.erreur}</p>}

        <button type="submit" disabled={enCours}
          className="w-full rounded-lg bg-slate-900 py-2 font-medium text-white disabled:opacity-50">
          {enCours ? "Connexion…" : "Se connecter"}
        </button>
      </form>
    </main>
  );
}
