import { describe, expect, it } from 'vitest'
import { juger } from './garde-lot.mjs'

const RACINE = 'C:\\Users\\segne\\tracker'
const TEMP = 'C:\\Users\\segne\\AppData\\Local\\Temp'
const PLANS = 'C:\\Users\\segne\\.claude\\plans'
const CTX = { racine: RACINE, liste: null, temp: [TEMP, '/tmp'], brouillons: [PLANS] }
const COPIE = `${RACINE}\\.claude\\worktrees\\l244`

const bash = (command, ctx = CTX) => juger({ tool_name: 'Bash', tool_input: { command } }, ctx)
const ecrire = (file_path, ctx = CTX, tool_name = 'Write') => juger({ tool_name, tool_input: { file_path } }, ctx)
const avecListe = (...autorises) => ({ ...CTX, liste: autorises })

describe('git : commandes qui défont un travail', () => {
  it.each([
    'git stash',
    'git stash pop',
    'git checkout src/a.ts',
    'git restore src/a.ts',
    'git clean -fd',
    'git clean -fd -- src android outils',
    'git reset --hard',
    'git switch main',
    'git rebase main',
    'git merge autre',
    'git merge --no-ff autre',
    'git merge --ff-only --abort',
    'git worktree add ../w',
    'git worktree remove --force .claude/worktrees/l244',
    'git branch -D vieux',
    'git tag v1',
    'git commit -m "x"',
    'git push origin main',
    'git -C "C:/Users/segne/tracker" stash',
    'git -c core.pager=cat checkout .',
    'git --no-pager reset',
    'GIT_TRACE=1 git checkout .',
    'cd src && git reset --hard',
    'git status; git clean -n',
    'git diff | git stash',
    'bash -c "git stash"',
    '(git checkout .)',
    'git stash drop',
    'git stash push -- src',
    'git rm src/a.ts',
    'git rm --cached src/a.ts',
    'git mv src/a.ts src/b.ts',
    'git apply correctif.patch',
    'git -C .claude/worktrees/l244 diff --binary HEAD | git apply --3way',
    'git read-tree HEAD',
    'git checkout-index -a -f',
    'git update-ref refs/heads/main HEAD',
    'git update-index --assume-unchanged src/a.ts',
    'git pull',
    'git cherry-pick abc123',
    'git revert abc123',
    'git am correctif.patch',
    'git commit-tree abc123 -m x',
    'git tag -d v1',
    'git tag -a v1 -m x',
    'git worktree prune',
    'git branch nouvelle',
    'git branch -m vieux neuf',
    'git branch -f main HEAD',
    'git branch -d vieux',
    'git branch --delete vieux',
    'git branch -c a b',
  ])('refuse %s', (commande) => {
    expect(bash(commande)).toEqual(expect.any(String))
  })

  it.each([
    'git status',
    'git status --short',
    'git diff -- src/checkout.ts',
    'git diff --stat | head',
    'git log --grep reset',
    'git log --oneline -5',
    'git show HEAD',
    'git blame src/a.ts',
    'git ls-files',
    'git grep stash',
    'git branch',
    'git branch -a',
    'git -C c:/Users/segne/tracker log -3',
    'echo "git stash"',
    "echo 'git commit -m x' > /dev/null",
    'grep -rn "git reset" docs',
    // Mise à jour d'une copie de travail (`/chaine`, lots en parallèle) : avance rapide seulement.
    'git merge --ff-only 04a33b5',
    'cd C:/Users/segne/tracker/.claude/worktrees/l244 && git merge --ff-only main',
    'git -C "C:/Users/segne/tracker/.claude/worktrees/l244" merge --ff-only main',
    // Lecture seule.
    'git fetch',
    'git fetch origin',
    'git stash list',
    'git stash show -p stash@{0}',
    'git tag',
    'git tag -l',
    "git tag --list 'v1.0.*'",
    'git worktree list',
    'git branch --show-current',
    'git branch -vv',
    'git branch -r',
    'git branch --contains HEAD',
    "git branch -l 'l2*'",
    'git branch --merged main',
  ])('laisse passer %s', (commande) => {
    expect(bash(commande)).toBeNull()
  })

  it('dit quoi faire à la place, en une ligne', () => {
    const m = bash('git stash')
    expect(m).toContain('dis-le dans ton rapport')
    expect(m).not.toContain('\n')
  })
})

describe("Bash : édition d'un fichier par un script", () => {
  it.each([
    "sed -i 's/a/b/' src/a.ts",
    "sed -i.bak 's/a/b/' src/a.ts",
    "sed -Ei 's/a/b/' src/a.ts",
    "sed -ni '1p' src/a.ts",
    "sed --in-place 's/a/b/' src/a.ts",
    "sed -i 's/a/b/' bureau/main.ts",
    "perl -pi -e 's/a/b/' src/a.ts",
    'perl -i.bak -ne print src/a.ts',
    'echo x > src/a.ts',
    'echo x >> src/a.ts',
    'echo x>src/a.ts',
    'echo x > android/app/build.gradle',
    'cat f > "C:/Users/segne/tracker/x.txt"',
    'echo x > C:/Users/segne/tracker/.claude/worktrees/l244/src/a.ts',
    'ls &> src/log.txt',
    'ls 2> erreurs.txt',
    'echo x | tee src/a.ts',
    'echo x | tee -a src/a.ts',
    "node -e \"require('fs').writeFileSync('a.txt','b')\"",
    "node --eval \"require('node:fs').appendFileSync('a.txt','b')\"",
    "python -c \"open('a.txt','w').write('x')\"",
    "python3 -c \"from pathlib import Path; Path('a').write_text('x')\"",
    "cat > src/a.ts <<'EOF'\nx\nEOF",
    "python3 - <<'EOF'\nopen('a.txt','w').write('x')\nEOF",
    'rm .claude/lot-fichiers.json',
    'rm C:/Users/segne/tracker/.claude/hooks/garde-lot.mjs',
    'rm -rf .claude/worktrees/l244',
    'rm .claude/worktrees/l244/.claude/hooks/garde-lot.mjs',
    'mv .claude/agents/lot.md /tmp/lot.md',
    'echo "{}" > .claude/lot-fichiers.json',
    'echo x > "$HOME/a.txt"',
    'bash -c "echo x > src/a.ts"',
    // `[ a > b ]` est une vraie redirection en bash (elle crée le fichier « b ») : refusée à raison.
    '[ a > b ]',
    "node -e \"require('fs').rmSync('src', { recursive: true })\"",
    "node -e \"require('fs').unlinkSync('src/a.ts')\"",
    "node -e \"const fs = require('fs'); fs.rm('src', () => {})\"",
    "node -e \"require('fs').mkdirSync('x')\"",
    "node -e \"require('fs').renameSync('a', 'b')\"",
  ])('refuse %s', (commande) => {
    expect(bash(commande)).toEqual(expect.any(String))
  })

  it.each([
    "sed -n '1,5p' src/a.ts",
    "sed -e 's/a/b/' src/a.ts",
    "sed -En 's/a/b/p' src/a.ts",
    'echo x > /dev/null',
    'npm run lint 2>&1',
    'node outils/verif.mjs --rapide 2>&1',
    'cd C:/Users/segne/tracker/.claude/worktrees/l244 && node outils/verif.mjs --rapide 2>&1',
    'cmd //c "cd /d C:\\Users\\segne\\tracker && npx vitest run src/a.test.ts"',
    'ls nope 2>/dev/null',
    'echo x > /tmp/a.txt',
    'echo x > C:/Users/segne/AppData/Local/Temp/claude/abc/scratchpad/a.txt',
    'echo x > "C:\\Users\\segne\\.claude\\plans\\revue-2710\\lot9-brief.md"',
    'echo x | tee /tmp/a.txt',
    'echo "a > b" | cat',
    "grep -n '=>' src/a.ts",
    'cat src/a.ts | head -5',
    "node -e \"console.log(1+1)\"",
    "node -e \"console.log(require('fs').readFileSync('a.txt','utf8'))\"",
    'python -c "print(1)"',
    'cat <<EOF\nsrc > x\ngit stash\nEOF',
    'rm /tmp/brouillon.txt',
    'rm src/vieux.ts',
    'rm C:/Users/segne/tracker/.claude/worktrees/l244/src/vieux.ts',
    'mv .claude/worktrees/l244/src/a.ts .claude/worktrees/l244/src/b.ts',
    'echo $((3>2))',
    'echo $(( 1 << 4 )) > /dev/null',
    "node -e \"console.log('rm')\"",
    "node -e \"console.log('rename, mkdir et unlink ne sont que des mots')\"",
  ])('laisse passer %s', (commande) => {
    expect(bash(commande)).toBeNull()
  })
})

describe('rm récursif', () => {
  it.each([
    'rm -rf src',
    'rm -r docs/backlog',
    'rm -R node_modules',
    'rm -fr android/app/build',
    'rm --recursive bureau',
    'rm -rf C:/Users/segne/tracker/.claude/worktrees/l244/src/core',
    'rm -rf .claude/worktrees/l244/node_modules',
    'rm -rf C:/Windows/x',
    'rm -rf /tmp/a src',
  ])('refuse %s', (commande) => {
    expect(bash(commande)).toEqual(expect.any(String))
  })

  it.each([
    'rm -rf /tmp/banc',
    'rm -rf C:/Users/segne/AppData/Local/Temp/claude/abc/scratchpad/banc',
    'rm -r "$TMPDIR/essai"',
    'rm -f src/a.ts',
    'rm src/a.ts src/b.ts',
  ])('laisse passer %s', (commande) => {
    expect(bash(commande)).toBeNull()
  })
})

describe("Edit et Write : où l'on peut écrire", () => {
  it.each([
    'C:\\Users\\segne\\tracker\\package.json',
    'src/package.json',
    'bureau/package.json',
    `${COPIE}\\package.json`,
    'C:\\Windows\\System32\\x.txt',
    'C:\\Users\\segne\\autre\\x.txt',
    'D:\\gong tracker\\Gtracker\\src\\a.ts',
    'C:\\Users\\segne\\.claude\\projects\\c--Users-segne-tracker\\memory\\MEMORY.md',
    'C:\\Users\\segne\\tracker\\docs\\ETAT_DU_PROJET.md',
    'C:\\Users\\segne\\tracker\\docs\\INVENTAIRE.md',
    'src/../docs/DECISIONS.md',
    'CLAUDE.md/../docs/HISTORIQUE.md',
    'C:\\Users\\segne\\tracker\\.claude\\agents\\lot.md',
    '.claude/lot-fichiers.json',
    '.claude/hooks/garde-lot.mjs',
    '.claude/settings.json',
    '~/x.txt',
  ])('refuse %s', (chemin) => {
    expect(ecrire(chemin)).toEqual(expect.any(String))
  })

  it.each([
    'C:\\Users\\segne\\tracker\\src\\a.ts',
    'c:/Users/segne/tracker/src/a.ts',
    '/c/Users/segne/tracker/src/a.ts',
    'C:/USERS/SEGNE/TRACKER/src/a.ts',
    'src/a.ts',
    'bureau/main.ts',
    'android/app/src/main/java/io/github/segneur/tracker/MainActivity.java',
    'outils/banc/lib/cdp.mjs',
    'CLAUDE.md',
    'C:\\Users\\segne\\tracker\\docs\\backlog\\244-atelier.md',
    'docs/backlog/353-x.md',
    'C:\\Users\\segne\\AppData\\Local\\Temp\\claude\\2e5b\\scratchpad\\a.txt',
    '/tmp/a.txt',
    'C:\\Users\\segne\\.claude\\plans\\revue-2710\\lot9-brief.md',
    '/c/Users/segne/.claude/plans/audit/notes.md',
  ])('laisse passer %s', (chemin) => {
    expect(ecrire(chemin)).toBeNull()
  })

  it('traite Edit, MultiEdit et NotebookEdit comme Write, et ignore les autres outils', () => {
    expect(ecrire('docs/ETAT_DU_PROJET.md', CTX, 'Edit')).toEqual(expect.any(String))
    expect(juger({ tool_name: 'NotebookEdit', tool_input: { notebook_path: 'docs/x.ipynb' } }, CTX)).toEqual(expect.any(String))
    expect(juger({ tool_name: 'Read', tool_input: { file_path: 'docs/ETAT_DU_PROJET.md' } }, CTX)).toBeNull()
    expect(juger({}, CTX)).toBeNull()
    expect(juger(undefined, CTX)).toBeNull()
  })
})

describe('copie de travail .claude/worktrees/<nom> (lots en parallèle)', () => {
  it('un agent lancé du dépôt principal écrit dans sa copie comme dans le dépôt', () => {
    expect(ecrire(`${COPIE}\\src\\a.ts`)).toBeNull()
    expect(ecrire('c:/users/segne/tracker/.claude/worktrees/l244/outils/verif.mjs')).toBeNull()
    expect(ecrire('.claude/worktrees/lot-2/bureau/main.ts')).toBeNull()
    expect(ecrire(`${COPIE}\\docs\\backlog\\244-x.md`)).toBeNull()
  })

  it('avec les mêmes refus que le dépôt : docs/, .claude/ de la copie, package.json', () => {
    expect(ecrire(`${COPIE}\\docs\\ETAT_DU_PROJET.md`)).toContain('docs/')
    expect(ecrire(`${COPIE}\\.claude\\hooks\\garde-lot.mjs`)).toContain('.claude')
    expect(ecrire(`${COPIE}\\package.json`)).toContain('package.json')
    expect(ecrire(`${RACINE}\\.claude\\worktrees\\l244`)).toContain('.claude')
  })

  it('un chemin relatif se lit depuis le dossier courant de la copie', () => {
    const ctx = { ...CTX, cwd: COPIE }
    expect(ecrire('src/a.ts', ctx)).toBeNull()
    expect(ecrire('docs/DECISIONS.md', ctx)).toContain('docs/')
    expect(bash('echo x > src/a.ts', ctx)).toEqual(expect.any(String))
  })

  it("un agent dont la copie est la racine (isolation de l'outil Agent) y écrit librement", () => {
    const ctx = { ...CTX, racine: COPIE }
    expect(ecrire(`${COPIE}\\src\\a.ts`, ctx)).toBeNull()
    expect(ecrire('src/a.ts', ctx)).toBeNull()
    expect(ecrire(`${COPIE}\\docs\\INVENTAIRE.md`, ctx)).toContain('docs/')
    expect(ecrire(`${COPIE}\\.claude\\agents\\lot.md`, ctx)).toContain('.claude')
    // Le dépôt principal est alors hors de sa racine.
    expect(ecrire(`${RACINE}\\src\\a.ts`, ctx)).toContain('hors du dépôt')
  })

  it('la liste du lot vaut aussi dans la copie, chemins relatifs à sa racine', () => {
    const liste = avecListe('src/pages/**')
    expect(ecrire(`${COPIE}\\src\\pages\\Home.tsx`, liste)).toBeNull()
    expect(ecrire(`${COPIE}\\src\\core\\a.ts`, liste)).toContain('liste du lot')
  })
})

describe('liste du lot (.claude/lot-fichiers.json)', () => {
  const liste = avecListe('src/pages/StatisticsPage.tsx', 'src/components/**', 'src/**/*.test.ts', 'docs/INVENTAIRE.md', 'android/**')

  it("laisse passer ce qu'elle cite, par chemin, `*` et `**`", () => {
    expect(ecrire('src/pages/StatisticsPage.tsx', liste)).toBeNull()
    expect(ecrire('src/components/ui/Bouton.tsx', liste)).toBeNull()
    expect(ecrire('src/core/a.test.ts', liste)).toBeNull()
    expect(ecrire('src/a.test.ts', liste)).toBeNull()
    expect(ecrire('android/app/build.gradle', liste)).toBeNull()
    expect(ecrire('c:/users/segne/tracker/src/components/A.tsx', liste)).toBeNull()
  })

  it('refuse le reste du dépôt', () => {
    expect(ecrire('src/pages/SettingsPage.tsx', liste)).toContain('liste du lot')
    expect(ecrire('src/core/a.ts', liste)).toContain('liste du lot')
    expect(ecrire('bureau/main.ts', liste)).toContain('liste du lot')
    expect(ecrire('docs/backlog/354-x.md', liste)).toContain('liste du lot')
  })

  it('lève le refus de docs/ pour un fichier cité, pas pour un autre', () => {
    expect(ecrire('docs/INVENTAIRE.md', liste)).toBeNull()
    expect(ecrire('docs/ETAT_DU_PROJET.md', liste)).toEqual(expect.any(String))
  })

  it('ne lève ni package.json ni .claude/', () => {
    const large = avecListe('package.json', '.claude/**', '**')
    expect(ecrire('package.json', large)).toContain('package.json')
    expect(ecrire('.claude/lot-fichiers.json', large)).toContain('.claude')
    expect(ecrire('.claude/agents/lot.md', large)).toContain('.claude')
  })

  it('ne lève pas les refus de Bash', () => {
    const large = avecListe('**')
    expect(bash('git stash', large)).toEqual(expect.any(String))
    expect(bash('echo x > src/a.ts', large)).toEqual(expect.any(String))
  })

  it('laisse le dossier temporaire et les briefs, même avec une liste', () => {
    expect(ecrire('/tmp/a.txt', liste)).toBeNull()
    expect(ecrire('C:\\Users\\segne\\.claude\\plans\\revue-2710\\lot9-brief.md', liste)).toBeNull()
  })

  it('une liste vide ou sans fichier lisible ne laisse rien passer dans le dépôt', () => {
    expect(ecrire('src/a.ts', avecListe())).toContain('liste du lot')
  })
})
