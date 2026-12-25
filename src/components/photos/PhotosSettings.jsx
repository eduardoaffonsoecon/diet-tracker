import { Images, Smartphone } from 'lucide-react';
import { formatBytes } from '../../lib/photos.js';
import DrivePlace from '../DrivePlace.jsx';
import { GOLD_ICON, LearnMore, RowIcon, RowText, Section, rowClass } from '../settings-ui.jsx';
import { Card } from '../ui.jsx';
import { usePhotos } from './photo-store.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Bloco "Fotos de progresso" dos Ajustes: quantas fotos há e quanto ocupam. As fotos ficam neste
// aparelho; quem as leva para outro lugar é o backup completo, na mesma página (BackupSection.jsx),
// que também tem a exportação só das fotos. `backupStatus`: a linha com a situação do backup no
// Google Drive, que vem de Ajustes (nada, com o backup desligado).
export default function PhotosSettings({ backupStatus = null }) {
  const photos = usePhotos();
  const summary = !photos.ready
    ? 'Carregando…'
    : !photos.available
      ? 'Este navegador não deixa o app guardar fotos'
      : photos.count === 0
        ? 'Nenhuma foto ainda'
        : `${plural(photos.count, 'foto', 'fotos')} em ${plural(photos.days.length, 'dia', 'dias')} · ${formatBytes(photos.bytes)}`;

  return (
    <Section title="Fotos de progresso">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!" data-photos-settings>
        <div className={rowClass}>
          <RowIcon Icon={Images} className={GOLD_ICON} />
          <RowText title="Fotos guardadas" hint={summary} hintId="photos-usage" />
        </div>
        {backupStatus}
      </Card>

      <LearnMore
        Icon={Smartphone}
        className="mt-1"
        summary={
          <DrivePlace
            off="As fotos ficam só neste aparelho e se perdem sem backup."
            on="As fotos ficam neste aparelho e no seu Google Drive."
          />
        }
      >
        <DrivePlace
          off="Se o app for desinstalado ou os dados dele forem limpos, elas somem. O backup completo leva todas em um arquivo, para guardar em outro lugar, como o seu Google Drive."
          on="O Drive guarda uma cópia sozinho, com o app aberto. O backup completo continua valendo como cópia a mais, em um arquivo."
        />
      </LearnMore>
    </Section>
  );
}
