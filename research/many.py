import re,html,json,urllib.request,urllib.parse,time,threading
from concurrent.futures import ThreadPoolExecutor as T
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"
def get(u,ua=UA,d=None,h={}):
    r=urllib.request.Request(u,data=d,headers={'User-Agent':ua,'Accept-Language':'ru',**h}); x=urllib.request.urlopen(r,timeout=14); b=x.read()
    m=re.search(rb'charset=["\']?([\w-]+)',b[:3000]); e=(x.headers.get_content_charset() or (m and m[1].decode()) or 'utf-8')
    return b.decode(e,'replace'),x.geturl()
S={'jut.su':('https://jut.su/anime/',r'href="(/[a-z0-9-]+/)"'),
'yummyani':('https://old.yummyani.me/',r'href="(/catalog/item/[^"#?]+)"'),
'animevost':('https://animevost.org/',r'href="((?:https?://[^/"]+)?/tip/[a-z-]+/\d+-[^"#]+\.html)"'),
'anidub':('https://online.anidub.com/',r'href="(https?://[^"]+/\d+-[^"#]+\.html)"'),
'anime365':('https://smotret-anime.org/',r'href="(/catalog/[a-z0-9-]+-\d+)(?:/[^"]*)?"'),
'dreamcast':('https://dreamerscast.com/',r'href="(/[^"]*(?:Release|release|home)[^"]*)"'),
'animedia':('https://amd.online/',r'href="(https?://[^"]+/\d+-[^"#]+\.html)"'),
'animestars':('https://animesss.com/',r'href="((?:https?://[^/"]+)?/aniserials/[^"#]+/\d+-[^"#]+\.html)"'),
'animespirit':('https://my.animespirit.ru/',r'href="(https?://[^"]+/\d+-[^"#]+\.html)"'),
'hdrezka':('https://hdrezka-home.tv/animation/',r'href="(https?://[^"]+/animation/[a-z-]+/\d+-[^"#]+\.html)"'),
'crunchyroll':('https://www.crunchyroll.com/ru',r'href="(/ru/series/[^"]+)"')}
L2C=dict(zip("aceopxyABCEHKMOPTXkmtnurb","асеорхуАВСЕНКМОРТХкмтпигь"));C2L=dict(zip("асеорхуАВСЕНКМОРТХкмті","aceopxyABCEHKMOPTXkmti"))
def fix(s):
    m=L2C if re.search('[бвгджзийлфцчшщъыьэюяБГДЖЗИЙЛПУФЦЧШЩЫЭЮЯ]',s) else C2L
    if not(re.search('[а-я]',s,re.I) and re.search('[a-z]',s,re.I)): return s
    return ' '.join(''.join(m.get(c,c) for c in w) if re.search('[а-я]',w,re.I) and re.search('[a-z]',w,re.I) else w for w in s.split())
def clean(s):
    s=html.unescape(re.sub('<[^>]+>',' ',s)); s=fix(re.sub(r'\s+',' ',s)); s=re.sub(r'\[.*?\]|\((?:19|20)\d\d\)','',s)
    s=re.sub(r'(?i)смотреть|онлайн|аниме|бесплатно|в хорошем качестве|все серии( и сезоны)?|на русском.*|hd\b.*','',s); return s.strip(' -—|»,:')
lock=threading.Lock(); last=[0]
def shiki(s):
    with lock:
        w=last[0]+.72-time.time(); 
        if w>0: time.sleep(w)
        last[0]=time.time()
    q='query($s:String!){animes(search:$s,limit:3){id name russian kind episodes}}'
    try: return json.loads(get('https://shikimori.io/api/graphql','anime-research',json.dumps({'query':q,'variables':{'s':s}}).encode(),{'content-type':'application/json'})[0])['data']['animes']
    except Exception as e: return []
def site(k):
    u,p=S[k]; o=[f'### {k}']
    try: s,b=get(u)
    except Exception as e: return o+[f'  ERR {e}']
    L=[x for x in dict.fromkeys(re.findall(p,s)) if not re.match(r'/(anime|search|login|register|user|films|by-|ongoing|news|forum|pm|im|rightholders)',x)]
    if len(L)<1: return o+[f'  нет ссылок {b} {len(s)}',str(re.findall(r'href="([^"]+)"',s)[10:22])]
    for x in L[2:8:2][:3] or L[:3]:
        v=urllib.parse.urljoin(b,x)
        try: t,_=get(v)
        except Exception as e: o.append(f'  {x} ERR {e}'); continue
        open('sites/p_'+k+'.html','w',encoding='utf-8').write(t)
        g=lambda r:[clean(m) for m in re.findall(r,t,re.S|re.I)]
        c=[y for y in dict.fromkeys(g(r'<h1[^>]*>(.*?)</h1>')[:1]+g(r'itemprop="(?:alternat\w+|name)"[^>]*>([^<]+)<')[:2]+g(r'<h2[^>]*>(.*?)</h2>')[:1]+g(r'property="og:title"[^>]*content="([^"]*)')[:1]+g(r'<title[^>]*>([^<]*)')[:1]) if 2<len(y)<160]
        parts=[]
        for y in c[:3]: parts+= [z for z in re.split(r'\s[/|]\s',y) if len(z)>2][:2]
        res=[(z[:45],[a['russian'][:45] for a in shiki(z)[:1]]) for z in dict.fromkeys(parts[:3])]
        fr=re.findall(r'<iframe[^>]+src="([^"]+)',t); link=re.findall(r'(?:shikimori\.\w+/animes/|myanimelist\.net/anime/|shikimori_id\D{0,5}|mal_id\D{0,5})(\w?\d+)',t)
        ep=re.findall(r'(?i)(?:data-(?:episode|ep|num|series|id_episode)\w*="\d+"|class="[^"]*(?:episode|seri[ea]|series)[^"]*")',t)
        o.append(f"  {x[:70]}\n     названия {res}\n     iframe {[f[:70] for f in fr[:2]]} id {link[:2]} серии {list(dict.fromkeys(ep))[:4]}")
    return o
if __name__=='__main__':
    with T(11) as t:
        for r in t.map(site,S): print('\n'.join(r))
