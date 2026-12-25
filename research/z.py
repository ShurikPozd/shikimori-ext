from many import *
def kodik():
    p,_=get('https://kodikplayer.com/serial/78350/3452972af286f1a2c98b22482c96eb97/720p',h={'Referer':'https://animejoy.ru/'})
    return 'kodik',re.findall(r'<option[^>]*>',p)[:4],re.findall(r'(?i)class="[^"]*(?:serial|series|season)[^"]*"',p)[:8]
def aniskip(): return 'aniskip',get('https://api.aniskip.com/v2/skip-times/52991/3?types[]=op&types[]=ed&episodeLength=0')[0][:400]
def norm(s): return re.sub(r'[^a-zа-я0-9]+',' ',(s or '').lower().replace('ё','е')).strip()
def pick(names,want=None):
    c={}
    for n in names:
        q='query($s:String!){animes(search:$s,limit:10){id name russian english synonyms kind episodes airedOn{year}}}'
        for a in json.loads(get('https://shikimori.io/api/graphql','anime-research',json.dumps({'query':q,'variables':{'s':n}}).encode(),{'content-type':'application/json'})[0])['data']['animes']: c[a['id']]=a
    import difflib
    def sc(a): 
        al=[a['name'],a['russian'],a['english'],*(a['synonyms'] or [])]
        return max(difflib.SequenceMatcher(None,norm(n),norm(x)).ratio() for n in names for x in al if x)+(.02 if a['kind']=='tv' else 0)+(.03 if (a['airedOn'] or {}).get('year')==want else 0)
    r=sorted(((round(sc(a),2),a['id'],a['russian'],a['kind']) for a in c.values()),reverse=True)[:2]; return names,r
print(*[f() for f in ()])
jobs=[kodik,aniskip,lambda:pick(['Ван Пис']),lambda:pick(['Аой Ашито 2','Aoashi Season 2']),lambda:pick(['Хантер х Хантер 2 (Фан-анимация)']),lambda:pick(['Бродяга (Фан-анимация)']),lambda:pick(['Naruto Shippuden Movie 7 The Lost Tower']),lambda:pick(["Невеста чародея: Мальчик с Запада и рыцарь горного тумана","Mahoutsukai no Yome: Nishi no Shounen to Seiran no Kishi"]),lambda:pick(['Атака титанов 2 сезон'])]
def run(f):
    try: return f()
    except Exception as e: return 'ERR '+str(e)
with T(4) as t:
    for r in t.map(run,jobs): print(r)
