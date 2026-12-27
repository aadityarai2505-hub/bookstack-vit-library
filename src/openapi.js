const string = { type: 'string' };
const integer = { type: 'integer' };
const date = { type: 'string', format: 'date-time' };
const ref = name => ({ $ref: '#/components/schemas/' + name });
const json = schema => ({ 'application/json': { schema } });
const fields = {
  title: { type: 'string', maxLength: 200 }, author: { type: 'string', maxLength: 200 },
  category: { type: 'string', maxLength: 80 }, isbn: { type: 'string', nullable: true },
  description: { type: 'string', maxLength: 3000, nullable: true }, archived: { type: 'boolean' }
};
const parameter = (name, location, schema = string, required = false) => ({ name, in: location, required, schema });
const id = parameter('id', 'path', string, true);
const paging = [parameter('limit','query',{ type:'integer', minimum:1, maximum:100, default:20 }),
  parameter('offset','query',{ type:'integer', minimum:0, maximum:1000000, default:0 })];
const page = schema => ({ type: 'object', properties: {
  items: { type: 'array', items: schema },
  page: { type: 'object', properties: { limit: integer, offset: integer, total: integer } }
} });
function operation(summary, { auth = true, optional = false, params = [], body, response, status = 200, tag = 'Library' } = {}) {
  const success = { description: 'Success' };
  if (response) success.content = json(response);
  const op = {
    summary, tags: [tag], parameters: params,
    security: auth ? [{ DemoIdentity: [] }] : optional ? [{}, { DemoIdentity: [] }] : [],
    responses: {
      [status]: success,
      ...Object.fromEntries([400,401,403,404,409,413,415,500].map(n => [n, {
        description: ({400:'Invalid input',401:'Identity required',403:'Forbidden',404:'Not found',409:'Conflict',413:'Body too large',415:'Unsupported content type',500:'Unexpected error'})[n],
        content: json(ref('Error'))
      }]))
    }
  };
  if (body) op.requestBody = { required: true, content: json(body) };
  return op;
}
export const openapi = {
  openapi: '3.0.3',
  info: { title: 'BookStack API', version: '1.0.0', description: 'Local library operations API. X-User-Id selects a demo member and is not production authentication.' },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { DemoIdentity: { type:'apiKey', in:'header', name:'X-User-Id', description:'Local demo member ID only.' } },
    schemas: {
      BookFields: { type:'object', additionalProperties:false, properties: fields },
      NewBook: { allOf: [ref('BookFields'), { type:'object', required:['title','author','category'] }] },
      Book: { type:'object', properties: { ...fields, id:string, copyCount:integer, availableCopies:integer,
        canBorrow:{type:'boolean'}, createdAt:date, updatedAt:date } },
      Copy: { type:'object', properties: { id:string, bookId:string, barcode:string,
        status:{type:'string',enum:['active','maintenance','retired']}, onLoan:{type:'boolean'} } },
      Loan: { type:'object', properties: { id:string, bookId:string, title:string, copyId:string, barcode:string,
        memberId:string, memberName:string, borrowedAt:date, dueAt:date,
        returnedAt:{type:'string',format:'date-time',nullable:true}, returnedBy:{type:'string',nullable:true}, renewals:integer,
        status:{type:'string',enum:['borrowed','overdue','returned']} } },
      Member: { type:'object', properties: { id:string, name:string, role:{type:'string',enum:['student','faculty','staff']} } },
      Error: { type:'object', properties: { error:{ type:'object', properties:{code:string,message:string} } } }
    }
  },
  paths: {
    '/health': { get: operation('Check API and database', { auth:false, response:{type:'object'} }) },
    '/openapi.json': { get: operation('Read API specification', { auth:false, response:{type:'object'} }) },
    '/me': { get: operation('Read current demo member', { response:ref('Member') }) },
    '/books': {
      get: operation('Browse catalogue', { auth:false, optional:true, params:[...paging,
        parameter('q','query'), parameter('category','query'),
        parameter('available','query',{type:'string',enum:['true','false']}),
        parameter('includeArchived','query',{type:'string',enum:['true','false']})], response:page(ref('Book')) }),
      post: operation('Add a book title', { body:ref('NewBook'), response:ref('Book'), status:201 })
    },
    '/books/{id}': {
      get: operation('Read book availability', { auth:false, optional:true, params:[id], response:ref('Book') }),
      patch: operation('Edit or archive a book', { params:[id], body:ref('BookFields'), response:ref('Book') })
    },
    '/books/{id}/copies': {
      get: operation('List physical copies', { params:[id], response:{type:'object',properties:{items:{type:'array',items:ref('Copy')}}} }),
      post: operation('Add a physical copy', { params:[id], body:{type:'object',required:['barcode'],properties:{barcode:string}}, response:ref('Copy'), status:201 })
    },
    '/copies/{id}': { patch: operation('Change copy status', { params:[id],
      body:{type:'object',required:['status'],properties:{status:{type:'string',enum:['active','maintenance','retired']}}}, response:ref('Copy') }) },
    '/loans': { post: operation('Borrow an available copy', { body:{type:'object',required:['bookId'],properties:{bookId:string}}, response:ref('Loan'), status:201 }) },
    '/loans/{id}': { get: operation('Read an owned loan or staff record', { params:[id], response:ref('Loan') }) },
    '/loans/{id}/return': { post: operation('Return a copy', { params:[id], response:ref('Loan') }) },
    '/loans/{id}/renew': { post: operation('Renew your loan once', { params:[id], response:ref('Loan') }) },
    '/me/loans': { get: operation('List your loans', { params:[...paging,parameter('state','query',{type:'string',enum:['current','history','all']})], response:page(ref('Loan')) }) },
    '/staff/loans': { get: operation('List library loans', { params:[...paging,parameter('state','query',{type:'string',enum:['active','overdue','returned','all']}),
      parameter('memberId','query'),parameter('bookId','query')], response:page(ref('Loan')) }) },
    '/staff/summary': { get: operation('Read inventory and loan totals', { response:{type:'object',properties:{
      books:integer,copies:integer,available:integer,onLoan:integer,overdue:integer
    }} }) }
  }
};
