// Texto de "Próxima pesagem: …" (describeNextWeighIn, em lib/weighin.js): "domingo",
// "amanhã, domingo" ou "hoje", que o leitor de tela ouve por extenso ("hoje, domingo").
export default function NextWeighIn({ next }) {
  if (next.spoken === next.label) return next.label;
  return (
    <>
      <span aria-hidden>{next.label}</span>
      <span className="sr-only">{next.spoken}</span>
    </>
  );
}
