import type { evolutionSummary } from "../sim/evolution";
export function EvolutionResults({ result }: { result: ReturnType<typeof evolutionSummary> }) {
  return (
    <div className="mt-4 space-y-2 text-left text-sm">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <strong className="font-display text-3xl text-primary">Nota {result.grade}</strong>
        <strong className="text-primary">+{result.coins + result.rewards} TurnoCoins</strong>
      </div>
      {result.missions.map((m) => (
        <div key={m.id} className="flex justify-between gap-2">
          <span>{m.name}</span>
          <span className={m.complete ? "text-success" : "text-muted-foreground"}>
            {m.complete ? `+${m.reward} coins` : "Não concluída"}
          </span>
        </div>
      ))}
      {result.allLightsOn && (
        <div className="flex justify-between text-success">
          <span>Todas as luzes acesas</span>
          <span>+{30 * result.level} coins</span>
        </div>
      )}
      {result.level === 2 && (
        <>
          <div className="flex justify-between">
            <span>Paletes armazenados</span>
            <strong>{result.stored}</strong>
          </div>
          <div className="flex justify-between">
            <span>Pedidos expedidos</span>
            <strong>{result.expedited}</strong>
          </div>
          <div className="flex justify-between">
            <span>Entrega externa</span>
            <strong>{result.deliveryCompleted ? "Concluída" : "Pendente"}</strong>
          </div>
        </>
      )}
      <div className="flex justify-between">
        <span>Cargas embarcadas</span>
        <strong>{result.shipped}</strong>
      </div>
      <div className="flex justify-between">
        <span>Transportes perdidos</span>
        <strong>{result.missed}</strong>
      </div>
      <div className="flex justify-between">
        <span>Luzes apagadas</span>
        <strong>{result.lightsOff}</strong>
      </div>
      <table className="w-full border-t border-border text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th className="py-2 text-left">Jogador</th>
            <th>Entregas</th>
            <th>Infrações</th>
          </tr>
        </thead>
        <tbody>
          {result.workers.map((w, i) => (
            <tr key={i}>
              <td className="py-1 font-bold">{w.name}</td>
              <td className="text-center">{w.delivered}</td>
              <td className="text-center">{w.infractions}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-primary">
        {result.completed
          ? result.level < 2
            ? "Próxima fase liberada!"
            : "Todas as fases concluídas!"
          : "Conclua o contrato principal para liberar a próxima fase."}
      </p>
    </div>
  );
}
