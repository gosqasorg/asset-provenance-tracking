import { describe, it, expect } from "vitest";
import { makeEncodedDeviceKey, validateKey } from '../../../../src/utils/keyFuncs';
import { readFile } from 'fs/promises';
import { writeFile } from 'fs/promises';
/* README: To add a test, add inside the global describe an additional it. For example:

describe("Group of tests", () => {
	it("Brief description that this tests foo", () => {
		var val = do_thing();
		expect(val).toBe(0);
	});

	it("Brief description that this tests bar", () => {
		// structured similar to above
	});

	it("Another test", () => {
		// More test contents
	});

	// More tests
})
*/

let timeout= 30000;
let api_url = "https://gosqasbe.azurewebsites.net/api";
let baseUrl = api_url + '/provenance/'
//api_url = "http://localhost:7071/api"
//baseUrl = api_url + '/provenance/'

// question for Vincent why put create a variable, is it to clean code?
// from Vincent: the question is unclear, rephrase?
let baseTestName;

describe(baseTestName = 'Group + Record History Update Tests', () => {
	let testName;

	// Placeholder
	// The most basic possible test
	// Testing to see if you update the existing record with text description
	it("smoketest", () => {
		expect(0).toBe(0);
	}, timeout);
	
	// -- Test Begin --//


	// Placeholder
	// Most basic + one feature
	//check if you add tags and an image it will be visible in the update
	it("<single-feature> test", () => {
		expect(0).toBe(0);
	});

	// Placeholder
	// Everything all at once
	it("feature-complete test", () => {
		expect(0).toBe(0);
	});

});


async function addRecordWithTags(baseUrl, deviceKey, tags) {
    let theUrl = `${baseUrl}${deviceKey}`;

    const updateData = {
      blobType: 'deviceRecord',
      description: "Adding record with tags",
      tags: tags,
      children_key: '',
    };
    
    const updateFormData = new FormData();
    updateFormData.append("provenanceRecord", JSON.stringify(updateData));
    
    return await fetch(theUrl, {
      method: "POST",
      body: updateFormData,
    });
}

describe("Record Update Tests", () => {

  // updating a record
  it("Update descriptions", async () => {
    //  Creating initial record key
    const deviceKey = await makeEncodedDeviceKey();
    let fullUrl = `${baseUrl}${deviceKey}`;
	  console.log("Update Test with description: " + deviceKey)
    
    const initialData = {
      blobType: 'deviceInitializer',
      deviceName: "Update Record Descripion",
      description: "Original description",
      tags: [],
      children_key: '',
      hasParent: false,
      isPublicKey: false,
    };
    
    const setupFormData = new FormData();
    setupFormData.append("provenanceRecord", JSON.stringify(initialData));
    
    const createResponse = await fetch(fullUrl, {
      method: "POST",
      body: setupFormData,
    });

    console.log(fullUrl)
    expect(createResponse.ok).toBe(true);

    // Update description of record
    const updateData = {
      blobType: 'deviceRecord',
      description: "Updated description",
      tags: [],
      children_key: '',
    };
    
    const updateFormData = new FormData();
    updateFormData.append("provenanceRecord", JSON.stringify(updateData));
    
    const updateResponse = await fetch(fullUrl, {
      method: "POST",
      body: updateFormData,
    });
    
    expect(updateResponse.ok).toBe(true);

    // Check if the update worked
    const getResponse = await fetch(fullUrl);
    const data = await getResponse.json();
    const record = JSON.parse(JSON.stringify(data[0]));
    
    expect(record.record.description).toBe("Updated description");
  });


  // Update with tags
  it("Update record tags", async () => {

    // === Start Section 1/3: Create Initial Record === //

    const deviceKey = await makeEncodedDeviceKey();
    let fullUrl = `${baseUrl}${deviceKey}`;

    const initialData = {
      blobType: 'deviceInitializer',
      deviceName: "Tag Test Record",
      description: "Testing tag updates",
      tags: [],
      children_key: '',
      hasParent: false,
      isPublicKey: false,
    };
    
    const setupFormData = new FormData();
    setupFormData.append("provenanceRecord", JSON.stringify(initialData));
    
    await fetch(fullUrl, { method: "POST", body: setupFormData });
    console.log("Update Test with tags: " + deviceKey);

    // === End Section 1/3: Create Initial Record === //

    // === Start Section 2/3: Update Tags === //

    let updateResponse = await addRecordWithTags(baseUrl, deviceKey, ['updated', 'test', 'tags'])

    // === End Section 2/3: Update Tags === //

    // === Start Section 3/3: Validate Update Operation === //

    // Check if update worked
    expect(updateResponse.ok).toBe(true);
    const getResponse = await fetch(fullUrl);
    const data = await getResponse.json();
    const record = JSON.parse(JSON.stringify(data[0]));
    
    expect(record.record.tags.length).toBe(3);
    expect(JSON.stringify(record.record.tags)).toBe('["updated","test","tags"]');

    // === End Section 3/3: Validate Update Operation === //
  });

  //  Update with attachment
  it("Update record with new attachment", async () => {
    // creating a new record
    const deviceKey = await makeEncodedDeviceKey();
    console.log("Update to show attachment: " + deviceKey);
    let fullUrl = `${baseUrl}${deviceKey}`;
    
    const initialData = {
      blobType: 'deviceInitializer',
      deviceName: "Attachment Update Test",
      description: "Original description",
      tags: [],
      children_key: '',
      hasParent: false,
      isPublicKey: false,
    };
    
    const setupFormData = new FormData();
    setupFormData.append("provenanceRecord", JSON.stringify(initialData));
    
    await fetch(fullUrl, { method: "POST", body: setupFormData });

    //  Changing the description, tags and attachement
    const updateData = {
      blobType: 'deviceRecord',
      description: "Updated with attachment",
      tags: ['attachment-test'],
      children_key: '',
    };
    
    const updateFormData = new FormData();
    updateFormData.append("provenanceRecord", JSON.stringify(updateData));
    
    const buffer = await readFile('./test/attachments/c200.jpg');
    const blob = new Blob([buffer], { type: 'image/jpeg' });
    updateFormData.append('updated-image.jpg', blob);
    
    const updateResponse = await fetch(fullUrl, {
      method: "POST",
      body: updateFormData,
    });
    
    expect(updateResponse.ok).toBe(true);

    // check if it works
    const getResponse = await fetch(fullUrl);
    const data = await getResponse.json();
    const record = JSON.parse(JSON.stringify(data[0]));
    
    expect(record.record.description).toBe("Updated with attachment");
    expect(record.record.tags.length).toBe(1);
    expect(record.attachments.length).toBeGreaterThan(0); 
  });


  // Update with recall
  it("Update with recall", async () => {
    // --- Note! If this test is updated, also update the example code in
    // --- GDT-OpenAPI-Spec.yaml > recall > x-scalar-examples
    // --- All that's needed is the recall call, from "Call the recall function" up to expect(recallResponse.ok)...

    // Create a group with one child
		const groupKey = await makeEncodedDeviceKey();
    const childKey = await makeEncodedDeviceKey();
    const grandchildKey = await makeEncodedDeviceKey();
    console.log("Update to test recall: " + groupKey);

    const groupFormData = new FormData();
		groupFormData.append("provenanceRecord", JSON.stringify({
			blobType: "deviceInitializer",
			deviceName: "grandparent_smoketest",
			description: "grandparent group for testing a recalled record",
			tags: [],
			children_key: [childKey],
			hasParent: false,
			isPublicKey: false
		}));

		const childFormData = new FormData();
		childFormData.append("provenanceRecord", JSON.stringify({
			blobType: "deviceInitializer",
			deviceName: "parent_smoketest",
			description: "parent group for testing a recalled record",
			tags: [],
			children_key: [grandchildKey],
			hasParent: false,
			isPublicKey: false
		}));

    const grandchildFormData = new FormData();
		grandchildFormData.append("provenanceRecord", JSON.stringify({
			blobType: "deviceInitializer",
			deviceName: "child_smoketest",
			description: "child record for testing a recalled record",
			tags: [],
			children_key: "",
			hasParent: false,
			isPublicKey: false
		})); 

		const [groupResponse, childResponse, grandchildResponse] = await Promise.all([
      fetch(`${baseUrl}${groupKey}`, {
				method: "POST",
				body: groupFormData,
			}),
			fetch(`${baseUrl}${childKey}`, {
				method: "POST",
				body: childFormData,
			}),
      fetch(`${baseUrl}${grandchildKey}`, {
				method: "POST",
				body: grandchildFormData,
			})
		]);

		expect(groupResponse.ok).toBe(true);
    expect(childResponse.ok).toBe(true);
    expect(grandchildResponse.ok).toBe(true);

    // Call the recall function to send recalled record to all the children and grandchildren
    const updateFormData = new FormData();
    updateFormData.append("provenanceRecord", JSON.stringify({deviceKey: groupKey}))
    const recallResponse = await fetch(`${api_url}/recall/${groupKey}`, {
      method: "POST",
      body: updateFormData,
    });   

    console.log('recall status:', recallResponse.status, 'url:', recallResponse.url);
    console.log('recall body:', await recallResponse.clone().text());
    expect(recallResponse.ok).toBe(true);
 
    // Test to see if the record was successfully recalled
    // To succeed, the record should exist in both group and child/grandchild record history
    let fullUrl = `${baseUrl}${groupKey}`;
    const getGroupResponse = await fetch(fullUrl);
    const groupData = await getGroupResponse.json();
    const groupRecord = JSON.parse(JSON.stringify(groupData[0]));

    expect(groupRecord.record.tags).toStrictEqual(['recall'])
    expect(groupRecord.record.description).toBe("Recalled");

    const getChildResponse = await fetch(`${baseUrl}${childKey}`);
    const childData = await getChildResponse.json();
    const childRecord = JSON.parse(JSON.stringify(childData[0]));

    expect(childRecord.record.tags).toStrictEqual(['recall'])
    expect(childRecord.record.description).toBe("Recalled");

    const getGrandchildResponse = await fetch(`${baseUrl}${childKey}`);
    const grandchildData = await getGrandchildResponse.json();
    const grandchildRecord = JSON.parse(JSON.stringify(grandchildData[0]));

    expect(grandchildRecord.record.tags).toStrictEqual(['recall'])
    expect(grandchildRecord.record.description).toBe("Recalled");
  }, timeout);

  // Update and send record entry to all children
  it("Update and send to all children", async () => {
      // Create a group with one child
      const groupKey = await makeEncodedDeviceKey();
      const childKey = await makeEncodedDeviceKey();
      const grandchildKey = await makeEncodedDeviceKey();
      console.log("Update to test sent_to_all_children: " + groupKey);
  
      const groupFormData = new FormData();
      groupFormData.append("provenanceRecord", JSON.stringify({
        blobType: "deviceInitializer",
        deviceName: "grandparent_smoketest",
        description: "grandparent group for testing sent_to_all_children",
        tags: [],
        children_key: [childKey],
        hasParent: false,
        isPublicKey: false
      }));
  
      const childFormData = new FormData();
      childFormData.append("provenanceRecord", JSON.stringify({
        blobType: "deviceInitializer",
        deviceName: "parent_smoketest",
        description: "parent group for testing sent_to_all_children",
        tags: [],
        children_key: [grandchildKey],
        hasParent: true,
        isPublicKey: false
      }));
  
      const grandchildFormData = new FormData();
      grandchildFormData.append("provenanceRecord", JSON.stringify({
        blobType: "deviceInitializer",
        deviceName: "child_smoketest",
        description: "child record for testing sent_to_all_children",
        tags: [],
        children_key: "",
        hasParent: true,
        isPublicKey: false
      }));
  
      const [groupResponse, childResponse, grandchildResponse] = await Promise.all([
        fetch(`${baseUrl}${groupKey}`, {
          method: "POST",
          body: groupFormData,
        }),
        fetch(`${baseUrl}${childKey}`, {
          method: "POST",
          body: childFormData,
        }),
        fetch(`${baseUrl}${grandchildKey}`, {
          method: "POST",
          body: grandchildFormData,
        })
      ]);
      
      expect(groupResponse.ok).toBe(true);
      expect(childResponse.ok).toBe(true);
      expect(grandchildResponse.ok).toBe(true);
  
      // Add a new record to the parent group
      const updateData = {
        blobType: 'deviceRecord',
        description: "Record to be sent to all children",
        tags: ['sent_to_all_children', 'update_test'],
      };
  
      const updateFormData = new FormData();
      updateFormData.append("provenanceRecord", JSON.stringify(updateData));
  
      const updateResponse = await fetch(`${baseUrl}${groupKey}`, {
        method: "POST",
        body: updateFormData,
      });

      // Call the notifyChildren function to send record to all the children and grandchildren
      const sendToChildrenResponse = await fetch(`${baseUrl}sendToChildren/${groupKey}`, {
        method: "POST",
        body: updateFormData,
      });
      
      expect(sendToChildrenResponse.ok).toBe(true);
  
      // Test to see if the record was successfully sent to all children
      // To succeed, the record should exist in both group and child/grandchild record history
      const getGroupResponse = await fetch(`${baseUrl}${groupKey}`);
      const groupData = await getGroupResponse.json();
      const groupRecord = JSON.parse(JSON.stringify(groupData[0]));
  
      expect(groupRecord.record.tags).toStrictEqual(['sent_to_all_children', 'update_test'])
      expect(groupRecord.record.description).toBe("Record to be sent to all children");
  
      const getChildResponse = await fetch(`${baseUrl}${childKey}`);
      const childData = await getChildResponse.json();
      const childRecord = JSON.parse(JSON.stringify(childData[0]));
  
      expect(childRecord.record.tags).toStrictEqual(['sent_to_all_children', 'update_test'])
      expect(childRecord.record.description).toBe("Record to be sent to all children");

      const getGrandchildResponse = await fetch(`${baseUrl}${grandchildKey}`);
      const grandchildData = await getGrandchildResponse.json();
      const grandchildRecord = JSON.parse(JSON.stringify(grandchildData[0]));

      expect(grandchildRecord.record.tags).toStrictEqual(['sent_to_all_children', 'update_test'])
      expect(grandchildRecord.record.description).toBe("Record to be sent to all children");
  }, timeout);
});




