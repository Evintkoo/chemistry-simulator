# Materials tutorial

The tutorial takes under ten minutes and needs no command line. Every step can be done with the keyboard. The same steps are listed on the Reference page of the materials edition.

## Create the starter project

On the Start page, choose the 256-atom starter. It creates a project with a face-centred cubic lattice of 256 atoms at density 0.8 and opens the designer.

## Check the structure

Open the structure page of the project (Start, Open, Structure). The cell and the positions of all 256 atoms are listed in units of sigma.

## Run the simulation

On the designer page (the project's New experiment link) keep the NVE values and choose Run. The run page shows the state and the live metrics until the run has succeeded.

## Scrub the trajectory

Open the Trajectory view and move the frame slider. Each frame is one stored frame; nothing is interpolated.

To measure a distance, give two atom ids and choose Euclidean or minimum image. "Unwrap positions" adds the periodic image counts back to the positions.

## Compute the radial distribution function

Open the Results view and choose Compute RDF.

## Export the run

Choose Export on the run page. The ZIP file holds the input, the results and the instructions to replay the run.
