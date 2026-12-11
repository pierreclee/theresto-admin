// Champ effacé par les règles de conservation de la modération (lot 4 : 2 ans après la
// dernière décision) : la valeur n'existe plus, seule la mention s'affiche.
export const ERASED_TEXT = "Effacé à l'issue de la durée de conservation";

export function ErasedText() {
  return <p className="text-sm text-gray-500 italic">{ERASED_TEXT}</p>;
}
