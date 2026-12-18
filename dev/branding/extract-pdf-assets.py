import xml.etree.ElementTree as ET
import re,copy,json,argparse,subprocess,tempfile,hashlib
from pathlib import Path
SVG='http://www.w3.org/2000/svg'; XL='http://www.w3.org/1999/xlink'
ET.register_namespace('',SVG);ET.register_namespace('xlink',XL)
parser=argparse.ArgumentParser(description="Extract the supplied public identities as original vector SVG assets.")
parser.add_argument("pdf",type=Path)
parser.add_argument("--output",type=Path,default=Path(__file__).resolve().parents[2]/"web/public/assets/brands")
args=parser.parse_args()
out=args.output
out.mkdir(parents=True,exist_ok=True)
scratch=tempfile.TemporaryDirectory(prefix="arezo-brand-assets-")
source_dir=Path(scratch.name)
for page in range(1,7):
 subprocess.run(["pdftocairo","-f",str(page),"-l",str(page),"-svg",str(args.pdf),str(source_dir/f"source-{page}.svg")],check=True)
def rect(n,ids):
 tag=n.tag.split('}')[-1]
 if tag=='path':
  vals=list(map(float,re.findall(r'-?\d+(?:\.\d+)?',n.get('d',''))))
  if len(vals)<2:return None
  b=(min(vals[::2]),min(vals[1::2]),max(vals[::2]),max(vals[1::2]))
 elif tag=='use':
  g=ids.get(n.get('{'+XL+'}href','').lstrip('#'))
  b=rect(g,ids) if g is not None else None
  if not b:return None
  x=float(n.get('x',0));y=float(n.get('y',0));b=(b[0]+x,b[1]+y,b[2]+x,b[3]+y)
 else:
  boxes=[b for child in list(n) if (b:=rect(child,ids))]
  if not boxes:return None
  b=(min(t[0]for t in boxes),min(t[1]for t in boxes),max(t[2]for t in boxes),max(t[3]for t in boxes))
 if n.get('transform','').startswith('matrix('):
  a,c1,c,d,e,f=map(float,re.findall(r'-?\d+(?:\.\d+)?',n.get('transform')))
  points=[(a*x+c*y+e,c1*x+d*y+f)for x in [b[0],b[2]]for y in [b[1],b[3]]]
  b=(min(p[0]for p in points),min(p[1]for p in points),max(p[0]for p in points),max(p[1]for p in points))
 return b
specs={
 'arezo-header':(1,(290,0,690,102)),
 'mahour-header':(2,(140,0,884,102)),
 'arezo-header-mobile':(4,(0,0,450,88)),
 'mahour-header-mobile':(5,(0,0,450,88.5)),
 'arezo-symbol':(1,(913,26,56,70)),
 'mahour-symbol':(3,(465,315,160,154)),
 'entry-title':(3,(330,60,370,195)),
 'arezo-entry-label':(3,(672.15,495,190.06,60)),
 'arezo-entry-label-mobile':(6,(296.79,476,110.09,35)),
 'mahour-entry-label':(3,(450.11,490,190.06,65)),
 'mahour-entry-label-mobile':(6,(168.18,476,110.09,35)),
 'arezo-footer':(4,(16,718,32,49)),
 'arezo-footer-desktop':(1,(302,665,68,99)),
 'mahour-footer':(2,(20,669,135,90)),
 'mahour-courses':(2,(300,568,445,74)),
 'mahour-footer-copy':(2,(295,682,465,58)),
}
for index,name in enumerate(['tailoring','computer','graphics','animation','painting','photography','printing']):
 right=1006.7177-index*82.86405
 specs['course-'+name]=(1,(right-72.6,571,74.6,75))
manifest={}
for name,(page,box)in specs.items():
 src=ET.parse(source_dir/f'source-{page}.svg').getroot();ids={n.get('id'):n for n in src.iter()if n.get('id')}
 x,y,w,h=box
 root=ET.Element('{'+SVG+'}svg',{'viewBox':f'{x} {y} {w} {h}','width':str(w),'height':str(h)})
 source_defs=src.find('{'+SVG+'}defs');defs=copy.deepcopy(source_defs)if source_defs is not None else ET.Element('{'+SVG+'}defs');root.append(defs)
 for n in list(src):
  if n.tag.endswith('defs'):continue
  b=rect(n,ids)
  if b and b[2]>=x-1 and b[0]<=x+w+1 and b[3]>=y-1 and b[1]<=y+h+1:root.append(copy.deepcopy(n))
 used={n.get('{'+XL+'}href','').lstrip('#')for n in root.iter()if n.tag.endswith('use')}
 for group in list(defs):
  for glyph in list(group):
   if glyph.get('id')not in used:group.remove(glyph)
 ET.ElementTree(root).write(out/(name+'.svg'),encoding='UTF-8',xml_declaration=True)
 manifest[name]={'page':page,'viewBox':list(box)}
(out/'reference.json').write_text(json.dumps({'source':args.pdf.name,'sourceSHA256':hashlib.sha256(args.pdf.read_bytes()).hexdigest(),'referenceSizes':{'desktop':[1024,768],'mobile':[450,768]},'colors':{'purple':'#90278e','blue':'#1a92d1','yellow':'#fff200','ink':'#231f20','green':'#006838'},'assets':manifest},ensure_ascii=False,indent=2)+'\n')
print('Extracted',len(specs),'original vector assets')

scratch.cleanup()
