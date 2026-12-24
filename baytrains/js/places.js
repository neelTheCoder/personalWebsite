// Landmarks people search for. Coordinates are approximate entrances: [name, area, lat, lon].
const P = `Ferry Building|San Francisco|37.7955|-122.3937
Oracle Park|San Francisco|37.7786|-122.3893
Chase Center|San Francisco|37.7680|-122.3877
Salesforce Tower and Transit Center|San Francisco|37.7897|-122.3966
Union Square|San Francisco|37.7880|-122.4075
Moscone Center|San Francisco|37.7842|-122.4016
SFMOMA|San Francisco|37.7857|-122.4011
City Hall|San Francisco|37.7793|-122.4193
Asian Art Museum|San Francisco|37.7802|-122.4162
Chinatown Dragon Gate|San Francisco|37.7907|-122.4056
Coit Tower|San Francisco|37.8024|-122.4058
Fisherman's Wharf|San Francisco|37.8080|-122.4177
Pier 39|San Francisco|37.8087|-122.4098
Exploratorium|San Francisco|37.8017|-122.3975
Lombard Street|San Francisco|37.8021|-122.4187
Ghirardelli Square|San Francisco|37.8060|-122.4230
Palace of Fine Arts|San Francisco|37.8020|-122.4486
Golden Gate Bridge Welcome Center|San Francisco|37.8078|-122.4750
Presidio Tunnel Tops|San Francisco|37.8020|-122.4580
Painted Ladies, Alamo Square|San Francisco|37.7764|-122.4330
Haight-Ashbury|San Francisco|37.7700|-122.4469
California Academy of Sciences|San Francisco|37.7699|-122.4661
de Young Museum|San Francisco|37.7715|-122.4687
Ocean Beach|San Francisco|37.7605|-122.5085
San Francisco Zoo|San Francisco|37.7330|-122.5030
Dolores Park|San Francisco|37.7596|-122.4269
Castro Theatre|San Francisco|37.7620|-122.4350
Mission Dolores|San Francisco|37.7644|-122.4269
Twin Peaks|San Francisco|37.7544|-122.4477
Bernal Heights Park|San Francisco|37.7432|-122.4149
UCSF Parnassus|San Francisco|37.7631|-122.4578
UCSF Mission Bay|San Francisco|37.7677|-122.3930
San Francisco State University|San Francisco|37.7219|-122.4782
Stonestown Galleria|San Francisco|37.7285|-122.4768
Zuckerberg SF General Hospital|San Francisco|37.7557|-122.4049
Cow Palace|Daly City|37.7067|-122.4187
San Francisco International Airport (SFO)|Airport|37.6164|-122.3910
Oakland Airport (OAK)|Airport|37.7126|-122.2121
San Jose Airport (SJC)|Airport|37.3639|-121.9289
Oakland Coliseum|Oakland|37.7516|-122.2005
Lake Merritt|Oakland|37.8049|-122.2577
Jack London Square|Oakland|37.7946|-122.2766
Fox Theater|Oakland|37.8081|-122.2701
Rockridge, College Avenue|Oakland|37.8445|-122.2517
UC Berkeley, Sather Gate|Berkeley|37.8703|-122.2595
Berkeley Bowl|Berkeley|37.8573|-122.2673
Stanford University Oval|Stanford|37.4299|-122.1692
Stanford Shopping Center|Palo Alto|37.4432|-122.1717
Stanford Stadium|Stanford|37.4345|-122.1611
Computer History Museum|Mountain View|37.4143|-122.0777
Shoreline Amphitheatre|Mountain View|37.4268|-122.0807
Levi's Stadium|Santa Clara|37.4033|-121.9694
SAP Center|San Jose|37.3328|-121.9012
San Jose State University|San Jose|37.3352|-121.8811
San Jose City Hall|San Jose|37.3377|-121.8863
The Tech Interactive|San Jose|37.3316|-121.8902
Santana Row|San Jose|37.3209|-121.9479
Hillsdale Shopping Center|San Mateo|37.5377|-122.3009
Downtown Walnut Creek|Walnut Creek|37.8988|-122.0608`;
const KX = Math.cos(37.77 * Math.PI / 180) * 111320;
export const geo = (lat, lon) => ({ x: (lon + 122.42) * KX, z: -(lat - 37.77) * 110990 });
export const PLACES = P.split('\n').map(l => { const [n, area, la, lo] = l.split('|'); return { n, area, ...geo(+la, +lo) }; });
export const CITIES = [['San Francisco', 37.768, -122.436], ['Oakland', 37.806, -122.262], ['Berkeley', 37.872, -122.275], ['San Jose', 37.334, -121.888], ['Palo Alto', 37.445, -122.153], ['Fremont', 37.553, -121.982], ['Richmond', 37.937, -122.352], ['Concord', 37.976, -122.03], ['Hayward', 37.668, -122.083], ['San Mateo', 37.563, -122.323], ['Mountain View', 37.39, -122.082], ['Walnut Creek', 37.905, -122.063], ['Antioch', 38.0, -121.805], ['Gilroy', 37.006, -121.567], ['Dublin', 37.704, -121.91], ['Daly City', 37.688, -122.468], ['Redwood City', 37.486, -122.231]].map(([n, a, b]) => ({ n, ...geo(a, b) }));
export const HOODS = [['Mission', 37.759, -122.4155], ['Castro', 37.7605, -122.4385], ['Sunset', 37.754, -122.494], ['Richmond District', 37.7795, -122.483], ['Noe Valley', 37.7505, -122.4335], ['Bayview', 37.733, -122.3885], ['Chinatown', 37.7955, -122.407], ['North Beach', 37.802, -122.411], ['SoMa', 37.777, -122.4065], ['Mission Bay', 37.7705, -122.3925], ['Potrero Hill', 37.7605, -122.4], ['Haight', 37.7702, -122.4455], ['Marina', 37.803, -122.437], ['Excelsior', 37.724, -122.426], ['Golden Gate Park', 37.7694, -122.484], ['Presidio', 37.7985, -122.4665], ['Pacific Heights', 37.7925, -122.4345], ['Nob Hill', 37.7935, -122.4155], ['Treasure Island', 37.8235, -122.3705], ['Alcatraz', 37.8267, -122.423]].map(([n, a, b]) => ({ n, ...geo(a, b) }));
