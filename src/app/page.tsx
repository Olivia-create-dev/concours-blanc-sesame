import { redirect } from "next/navigation";

// L'accueil renvoie vers la connexion (le portier redirige ensuite si déjà connecté)
export default function Accueil() {
  redirect("/connexion");
}
