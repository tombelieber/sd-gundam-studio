// The transport and voices share the same playback limits.
export const speeds=[[.125,'⅛'],[.25,'¼'],[.5,'½'],[.75,'¾'],[1,'1'],[1.5,'1.5'],[2,'2']]
export const validRate=value=>Number.isFinite(value)&&value>=speeds[0][0]&&value<=speeds.at(-1)[0]
