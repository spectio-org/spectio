"""Dry run of round 35 rows: python dry.py <n>...  (in a SLURM job on the cluster)."""
import json, os, shutil, subprocess, sys
from pathlib import Path

T = Path('/scratch/tweber/spectio-t1')
D = T / 'r35/dry'
C = T / 'data/pipelines/github.com'
rows = {r['n']: r for r in json.loads(open(T / 'r35/plan.json').read().replace('$DATA', str(T / 'r32/data')))['plan']}

for n in map(int, sys.argv[1:]):
    r = rows[n]
    try:
        src = C / r['location'] / r['version']
        if not src.is_dir():
            src = D / 'src' / str(n)
            if not src.is_dir():
                url = 'https://github.com/%s.git' % r['location']
                sha = len(r['version']) == 40
                subprocess.run(['git', 'clone', '-q', '--recurse-submodules', *([] if sha else ['--depth', '1', '--branch', r['version']]),
                                url, str(src)], check=True, capture_output=True)
                if sha:
                    subprocess.run(['git', '-C', str(src), 'checkout', '-q', r['version']], check=True, capture_output=True)
        w = D / str(n)
        shutil.rmtree(w, ignore_errors=True)
        wd = r.get('directory', '.')

        def skip(d, names):
            out = [x for x in names if x in ('.git', '.snakemake') or os.path.islink(os.path.join(d, x))]
            if wd == '.' and Path(d) == src:
                out.append('resources')
            return out

        shutil.copytree(src, w, ignore=skip)
        a = r.get('args', '').split()

        def opt(f):
            return a[a.index(f) + 1] if f in a else None

        env = dict(os.environ)
        venv = '/scratch/tweber/spectio-checks/' + ('smk-9.16.1' if r.get('engine_version') == '9.16.1' else 'smk-new')
        launcher = D / ('snakemake-%s.sh' % n)
        launcher.write_text((T / 'snakemake.sh').read_text().replace('/scratch/tweber/spectio-checks/smk-new/bin', venv + '/bin'))
        cmd = ['bash', str(launcher)]
        if r.get('engine_packages'):
            lib = D / 'pylib' / str(n)
            subprocess.run(['/home/tweber/.local/bin/uv', 'pip', 'install', '-q', '--python',
                            venv + '/bin/python', '--target', str(lib),
                            *r['engine_packages']], check=True, capture_output=True)
            site = D / 'site' / str(n)
            site.mkdir(parents=True, exist_ok=True)
            (site / 'sitecustomize.py').write_text(
                'import site, sys\nif sys.prefix == %r:\n    site.addsitedir(%r)\n' % (venv, str(lib)))
            env['PYTHONPATH'] = str(site)
        cmd += ['-n', '--cores', '16', '--default-resources', 'mem_mb=%s' % r.get('default_mem_mib', 8192),
                '--sdm', 'conda']
        snake = opt('--snakefile') or ('workflow/Snakefile' if (w / 'workflow/Snakefile').is_file() else 'Snakefile')
        cmd += ['--snakefile', str(w / snake), '--directory', str(w / wd)]
        cfg = [str(w / opt('--configfile'))] if opt('--configfile') else []
        params = {**(r.get('config') or {}), **(r.get('params') or {})}
        if params:
            (w / 'dry-params.json').write_text(json.dumps(params))
            cfg.append(str(w / 'dry-params.json'))
        if cfg:
            cmd += ['--configfile', *cfg]
        if r.get('set_resources'):
            cmd.append('--set-resources')
            cmd += ['%s:%s=%s' % (rule, k, v) for rule, kv in r['set_resources'].items() for k, v in kv.items()]
        if r.get('targets'):
            cmd += ['--', *r['targets']]
        q = subprocess.run(cmd, env=env, cwd=w / wd, capture_output=True, text=True, timeout=900)
        out = q.stdout + q.stderr
        total = [l for l in out.splitlines() if l.startswith('total ')]
        if q.returncode == 0 and total:
            print(n, 'PASS', r['location'], total[-1], flush=True)
        else:
            print(n, 'FAIL', r['location'], 'exit', q.returncode,
                  '\n   ' + '\n   '.join(out.strip().splitlines()[-12:]), flush=True)
    except subprocess.CalledProcessError as e:
        print(n, 'FAIL setup', r['location'], (e.stderr or b'')[-600:], flush=True)
    except Exception as e:
        print(n, 'FAIL setup', r['location'], repr(e)[:600], flush=True)
