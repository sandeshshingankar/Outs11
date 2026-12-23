export const items=['Scientific calculator','Drawing kit','Textbook','Lab coat','Tripod','Camera','Projector','Sports gear','Musical instrument','Other study equipment'];
export const places=['Campus library','Main gate','Student centre','Cafeteria'];
export type Ad={id:string;item:string;title:string;kind:string;place:string;rate:number;days:number;pickup:string;state:string;mine:boolean;sent:boolean;requests:{id:string;code?:string;state:string;days:number}[]};
