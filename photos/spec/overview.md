This site is a simple static HTML/CSS webpage that I wrote for my wedding. Now that the wedding has passed and we've returned from the honeymoon, I would like to set up a page that functions as a gallery that allows visitors to view our honeymoon photos. The actual site is hosted on Cloudflare, and is deployed from the remote Github repository via worker. I plan on making manual edits to the CSS, but would like assistance in image manipulation and creating and maintaining a JSON file of photo data to display on the page.

## The Photos

The photos were taken from different cameras (two cellphone, one digital camera), and are higher resolution than what's needed for web. The photos in `/photos/raw` are the original photo files. Right now, only about half of the photos are here. More will be uploaded soon.
There are a few videos intermixed with the photos. They should all be around 25-40s in length, mp4s, using the HEVC codec.
Some of the photos are panoramas, and thus have very different aspect ratios.

Media will belong to one of the following Photo Categories:
- Tacoma
- Lake Quinault Lodge
- Olympic Peninsula Exploration
- Visiting Seattle
- Pike Place Market
- Bainbridge Island
- The Museum of Flight
- Hotel Sorrento
- Downtown Seattle

## Step 1: Generate thumbnails, web-sized photos, and JSON data file

### Thumbnails
- For each original photo, generate one .webp thumbnail. Maintain the same aspect ratio the original photo had, but aim for a 600px width (with the exception of any horizontal panoramas). Place the thumbnails in `/photos/thumbnails`.

### Web-sized photos
- Generate one web-sized .jpg in `/photos/img`. These don't need a strict aspect ratio or size, but the main goal is size reduction of the photos. Something in between 500kb-1mb without sacrificing too much image quality. (Panoramas can exceed this limit.)

### Videos
- The videos should get a similar size-reduction treatment. I think reducing them to 720p will be enough. They don't need to stay HEVC--switching to a different codec or compression to reduce file size is acceptable.
**Note:** There aren't many videos, so if converting them adds a lot of complexity to the task, we can mark that as out of scope and I can plan on doing this myself.

### Create a JSON file that will contain the data for all media.
Create this file at `photos/photo-data.json`.
Since this a static site, we will use this JSON file as a quasi-database to persist data. The "Edit" page will alter data in this JSON file, and the actual gallery will generate based on the entries in this file.

Each media object should have the following keys:
- ID (filename without extension)
- type (photo or video)
- date (taken from EXIF)
- URL (a relative URL to the `/photos/img` file location)
- thumbnail (relative URL to the `/photos/thumbnails` location)
- panorama (integer flag, used as an enum. 0 = not a panorama. 1 = vertical panorama. 2 = horizontal panorama)
- caption (string)
- category (one of the Photo Categories listed above, slugified, i.e. "Pike Place Market" becomes `pike-place-market`). Uncategorized photos should be `null`.
- featured (boolean, will be used to alter the grid display in the final gallery)

## Step 2: Create an "Edit" page.

Create a web page at `/photos/edit` that will allow an authorized user to add captions and set a category for each image. Install jQuery on this page and plan to use it to keep the syntax readable for any element generation or form events required for the implementation.

### Authorization
This page needs light authorization. The page will only be up while my spouse and I are finalizing captions and categories, but it will be exposed to the internet and anyone with the URL could access it. I would like to have a simple PIN verification on page access, and you can only edit images if you provide the proper PIN on page load.

### The Edit Page
On page load, the page should generate a thumbnail for each entry in the JSON file, along with an accompanying form that allows for the caption to be set (`<textarea>`) and the category to be set (`<select>`). There should be a checkbox labeled "Featured?" that sets whether an image should be considered featured or not.
When the page loads, the form inputs should be locked from user input. Each form should have an "Edit" button that unlocks that form for editing, and a "Save" submit button.
When the "Save" button is clicked on an open form, that writes the data from the form to the specific node in the JSON file, and re-locks the form. After a successful write, the rest of the nodes displayed should re-populate their form values from the JSON file. (This is intended to cut down on the possibility of data being overwritten by simultaneous page users.)

## Step 3: Build the Gallery Page
The actual gallery for the images will be located at `/photos/honeymoon`. I would like to generate galleries using [GLightbox](https://github.com/biati-digital/glightbox), one gallery per photo category. The thumbnails should be displayed in chronological order in a responsive flex grid. Clicking on an image in a gallery category opens the web version image in a lightbox, with the caption displayed beneath it.
Panoramas should display with an icon in the bottom right of the thumbnail, while videos should display with a "play" icon over the center of the thumbnail.
A featured image should get its own CSS class, and display larger in the grid. For the rough draft, we'll try 3x width/2x height.

## Acceptance

This repo doesn't have any kind of testing framework, so plan on validating the form features and edit forms. I will plan on manually verifying the page displays.