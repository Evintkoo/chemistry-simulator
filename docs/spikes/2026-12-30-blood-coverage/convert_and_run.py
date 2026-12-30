import json,os,re,subprocess,sys,shutil,glob
C='/private/tmp/claude-501/s/344555742006/scratchpad/cov'; W=C+'/work7'; shutil.copytree(C+'/demo5p',W,dirs_exist_ok=True); os.chdir(W)
E=dict(os.environ,PATH=os.path.expanduser('~/.blood/bin:')+os.environ['PATH'],BLOOD_JOBS='2',BLOOD_OBJ_CACHE='0')
src=open('calc_tests.blood').read(); os.unlink(W+'/calc_tests.blood'); n=0; fns=[]
def sub(m):
    global n; seed='seed' in (m[2] or ''); fns.append((f'cov_test_{n}',m[1],seed)); r=f"pub fn cov_test_{n}{'(seed: u64)' if seed else '()'} {{"; n+=1; return r
src=re.sub(r'^test "([^"]*)"\s*(\([^)]*\))?\s*\{',sub,src,flags=re.M); open('calc_cov.blood','w').write(src)
main=['namespace demo','','pub fn main() needs { std.sys.Env } {','    let which = std.os.args()']
main=['namespace demo','','pub fn main() {']+[f"    demo.calc.{f}({'3u64' if s else ''}){{Q{i}}}" for i,(f,_,s) in enumerate(fns)]+['}','']
eff={}
def render():
    s=src
    for f,_,_s in fns:
        N,F=eff.get(f,(set(),set())); c=(' needs { '+', '.join(sorted(N))+' }' if N else '')+(' fails { '+', '.join(sorted(F))+' }' if F else '')
        s=re.sub(rf'(pub fn {f}\([^)]*\)) \{{',lambda m:m[1]+c+' {',s)
    open('calc_cov.blood','w').write(s)
    N,F=eff.get('main',(set(),set())); m='\n'.join(main)
    for i,(f,_,_s) in enumerate(fns): m=m.replace(f'{{Q{i}}}','?' if eff.get(f,(0,set()))[1] else '')
    c=(' needs { '+', '.join(sorted(N))+' }' if N else '')+(' fails { '+', '.join(sorted(F))+' }' if F else '')
    open('main.blood','w').write(m.replace('pub fn main() {','pub fn main()'+c+' {'))
for r in range(8):
    render(); o=subprocess.run(['blood','--db',C+'/db17','--json','--all-errors','check'],capture_output=True,text=True,env=E); d=json.loads(o.stdout)
    ds=[x if isinstance(x,str) else json.dumps(x) for x in d.get('diagnostics',[])]; bad=[x for x in ds if 'rejected' in x or 'unsupported' in x]
    if not bad: print('clean after',r,'rounds'); break
    ch=0
    for x in bad:
        w=re.search(r'\(demo\.(?:calc\.)?(\w+)\) at',x); a=re.search(r'write `needs \{ ([^}]*) \}`',x); b=re.search(r"add `([\w.]+)` to this function's `fails",x)
        if w and (a or b):
            e=eff.setdefault(w[1],(set(),set())); (e[0] if a else e[1]).update((a or b)[1].split(', ')); ch=1
    if not ch: print('stuck',bad[0][:600]); break
E.update(BLOOD_CC=C+'/bcov/clang',BCOV_SITES=C+'/bcov/w7.sites',BCOV_OUT=C+'/bcov/w7.hits')
o=subprocess.run(['blood','--db',C+'/db17b','build','--dev','--symbols','demo.main','-o',C+'/p7'],capture_output=True,text=True,env=E); print((o.stdout+o.stderr)[-500:])
print('run exit',subprocess.run([C+'/p7']).returncode)
S=set(open(C+'/bcov/w7.sites').read().split()); H=set(open(C+'/bcov/w7.hits').read().split())
sh=lambda s:re.sub(r'.*demo_demo\.','',s)
print('functions',sorted({re.sub(r'\$.*','',sh(s)) for s in S})); print('sites',len(S),'hit',len(H)); print('missed',sorted(re.sub(r'\$\w+','',sh(s)) for s in S-H))
