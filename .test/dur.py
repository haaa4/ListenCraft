import sys, struct
def dur(p):
    data = open(p,'rb').read()
    i = 0
    if data[:3] == b'ID3':
        size = (data[6]<<21)|(data[7]<<14)|(data[8]<<7)|data[9]
        i = 10 + size
    br = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]
    sr = [44100,48000,32000]
    frames = 0; total = 0.0
    while i < len(data)-4:
        if data[i]==0xFF and (data[i+1]&0xE0)==0xE0:
            ver=(data[i+1]>>3)&3; layer=(data[i+1]>>1)&3
            bri=(data[i+2]>>4)&0xF; sri=(data[i+2]>>2)&3; pad=(data[i+2]>>1)&1
            if bri==0 or sri==3 or ver!=3 or layer!=1:
                i+=1; continue
            bitrate=br[bri]*1000; srate=sr[sri]
            spf = 1152
            flen = int(spf/8*bitrate/srate)+pad
            total += spf/srate
            frames+=1
            i += flen
        else:
            i+=1
    return frames, total, (total/frames if frames else 0)
for p in sys.argv[1:]:
    f,t,spf = dur(p)
    print(f"{p}: frames={f} duration={t:.3f}s")
