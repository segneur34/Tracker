import { answerImportQuestion, answerWatchQuestion, useLibraryFields } from '../hooks/useSessionLibrary';
import Button from './ui/Button';
import Dialog from './ui/Dialog';

const ROW = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' } as const;

/**
 * Question posée avant d'importer un dossier qui contient plusieurs activités de montre, dans le cadre de toutes les
 * pages : l'import peut partir du menu « … » d'une bibliothèque comme de Réglages. Fermer la fenêtre revient à refuser.
 * Variante de la montre branchée au PC (lot 295), dès plus d'une session nouvelle : « Tout importer », « Pas maintenant »
 * (la question revient au branchement suivant, comme en fermant la fenêtre) ou « Ignorer celles-ci ».
 */
function ImportQuestion() {
  const { importQuestion, watchQuestion } = useLibraryFields('importQuestion', 'watchQuestion');
  if (watchQuestion) {
    const later = () => answerWatchQuestion('later');
    return (
      <Dialog title="Sessions de la montre" onClose={later}>
        <p className="ui-hint">
          {watchQuestion.count} sessions de la montre ne sont pas encore dans Tracker, tout importer ?
          {' '}« Pas maintenant » : la question reviendra au prochain branchement. « Ignorer celles-ci » : elles ne seront plus proposées.
        </p>
        <div style={ROW}>
          <Button variant="primary" onClick={() => answerWatchQuestion('all')}>Tout importer</Button>
          <Button variant="ghost" onClick={later}>Pas maintenant</Button>
          <Button variant="ghost" onClick={() => answerWatchQuestion('ignore')}>Ignorer celles-ci</Button>
        </div>
      </Dialog>
    );
  }
  if (!importQuestion) return null;
  const refuse = () => answerImportQuestion(false);
  return (
    <Dialog title="Importer tout le dossier ?" onClose={refuse}>
      <p className="ui-hint">
        {importQuestion.watchActivities} activités de montre dans ce dossier, tout importer ?
        {' '}Pour n'en prendre que certaines, copiez d'abord ces fichiers dans un dossier à part, ou choisissez-les un par un avec « Importer des GPX ou FIT ».
      </p>
      <div style={ROW}>
        <Button variant="primary" onClick={() => answerImportQuestion(true)}>Tout importer</Button>
        <Button variant="ghost" onClick={refuse}>Annuler</Button>
      </div>
    </Dialog>
  );
}

export default ImportQuestion;
