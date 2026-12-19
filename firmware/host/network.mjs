import {isIPv4} from 'node:net';

// LAN access is opt-in and limited to one explicitly configured private /24.
export function inConfiguredLan(address, subnet=process.env.KITBOX_LAN_SUBNET){
 if(!isIPv4(address)||!subnet?.endsWith('/24'))return false;
 const base=subnet.slice(0,-3);
 if(!isIPv4(base))return false;
 const octets=base.split('.').map(Number);
 if(octets[3]!==0||!(octets[0]===10||(octets[0]===172&&octets[1]>=16&&octets[1]<=31)||(octets[0]===192&&octets[1]===168)))return false;
 return address.split('.').slice(0,3).join('.')===octets.slice(0,3).join('.');
}
