"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Affiche le temps restant avant une heure donnée, puis recharge la page à zéro
export default function CompteARebours({ cible, serveurMaintenant }: { cible: string; serveurMaintenant: number }) {
  const router = useRouter();
  const [ecart] = useState(() => serveurMaintenant - Date.now()); // corrige une horloge d'ordinateur décalée
  const [reste, setReste] = useState(() => new Date(cible).getTime() - serveurMaintenant);

  useEffect(() => {
    const minuteur = setInterval(() => {
      const r = new Date(cible).getTime() - (Date.now() + ecart);
      setReste(r);
      if (r <= 0) {
        clearInterval(minuteur);
        router.refresh();
      }
    }, 1000);
    return () => clearInterval(minuteur);
  }, [cible, ecart, router]);

  if (reste <= 0) return <span>C&apos;est l&apos;heure !</span>;

  const s = Math.floor(reste / 1000);
  const jours = Math.floor(s / 86400);
  const heures = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secondes = s % 60;

  return (
    <span className="font-mono">
      {jours > 0 && `${jours} j `}
      {heures > 0 && `${heures} h `}
      {minutes} min {String(secondes).padStart(2, "0")} s
    </span>
  );
}
